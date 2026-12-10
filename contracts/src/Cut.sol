// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IERC3009 {
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}

/// @title Cut
/// @notice Affiliate payments in stablecoins. A sale made through an affiliate is split in the
/// same transaction: merchant, affiliate, an optional cashback to the buyer, and Cut's fee.
/// Merchants can hold commissions for a return window and claw them back on refund.
contract Cut is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Offer {
        address merchant;
        address payout;
        uint96 price;
        uint16 commissionBps;
        uint96 maxCommission; // per sale, 0 = no cap
        uint96 dailyCap; // commission per affiliate per day on this offer, 0 = no cap
        uint32 hold; // seconds the commission is held for returns, 0 = paid instantly
        bool active;
        uint64 sold;
        uint256 merchantId; // CutIdentity id, 0 = not linked
        string name;
        string uri;
    }

    enum State {
        None,
        Held,
        Paid,
        Refunded
    }

    struct Sale {
        uint256 offerId;
        address buyer;
        uint256 affId;
        address affiliate;
        uint96 price;
        uint96 commission; // gross, before Cut's fee
        uint96 fee;
        uint96 rebate; // cashback to the buyer, taken from the affiliate's share
        uint64 at;
        uint64 releaseAt;
        State state;
    }

    struct Quote {
        uint96 price;
        uint96 toMerchant;
        uint96 commission;
        uint96 fee;
        uint96 rebate;
        uint96 toAffiliate;
        uint64 releaseAt;
    }

    uint16 public constant MAX_COMMISSION_BPS = 5000;
    uint16 public constant MAX_FEE_BPS = 2000; // Cut's fee is a share of the commission, never of the price
    uint32 public constant MAX_HOLD = 60 days;

    IERC20 public immutable token;
    IERC721 public immutable identity;

    uint16 public feeBps;
    address public treasury;

    uint256 public offerCount;
    uint256 public saleCount;

    mapping(uint256 => Offer) private _offers;
    mapping(uint256 => Sale) public sales;

    mapping(uint256 => uint16) public rebateBps; // affId => share of their commission returned to buyers
    mapping(address => mapping(uint256 => bool)) public banned; // merchant => affId
    mapping(uint256 => mapping(uint256 => mapping(uint256 => uint96))) public commissionOnDay; // offer => aff => day

    mapping(uint256 => uint256) public paidOut; // affId => commission released to the affiliate
    mapping(uint256 => uint256) public pendingOf; // affId => commission still held
    mapping(uint256 => uint64) public salesCountOf; // affId => sales driven
    mapping(address => uint256) public revenueOf; // merchant => gross sales

    mapping(address => uint256[]) private _offersOf;
    mapping(uint256 => uint256[]) private _salesOfAff;
    mapping(address => uint256[]) private _salesOfBuyer;
    mapping(uint256 => uint256[]) private _salesOfOffer;

    event OfferCreated(uint256 indexed offerId, address indexed merchant, uint256 indexed merchantId, uint96 price, uint16 commissionBps, string name);
    event OfferUpdated(uint256 indexed offerId, uint96 price, uint16 commissionBps, uint96 maxCommission, uint96 dailyCap, uint32 hold, bool active);
    event Sold(
        uint256 indexed saleId,
        uint256 indexed offerId,
        uint256 indexed affId,
        address buyer,
        address affiliate,
        uint96 price,
        uint96 commission,
        uint96 fee,
        uint96 rebate,
        uint64 releaseAt
    );
    event Released(uint256 indexed saleId, uint256 indexed affId, uint96 toAffiliate);
    event Refunded(uint256 indexed saleId, address indexed buyer, uint96 amount, uint96 clawedBack);
    event Banned(address indexed merchant, uint256 indexed affId, bool banned);
    event RebateSet(uint256 indexed affId, uint16 bps);
    event FeeSet(uint16 feeBps, address treasury);

    error BadInput();
    error NotMerchant();
    error NotIdentityOwner();
    error OfferClosed();
    error PriceChanged();
    error SelfReferral();
    error AffiliateBanned();
    error UnknownAffiliate();
    error NotHeld();
    error StillHeld();
    error HoldOver();

    constructor(IERC20 token_, IERC721 identity_, address owner_, address treasury_, uint16 feeBps_) Ownable(owner_) {
        if (address(token_) == address(0) || address(identity_) == address(0) || treasury_ == address(0)) revert BadInput();
        if (feeBps_ > MAX_FEE_BPS) revert BadInput();
        token = token_;
        identity = identity_;
        treasury = treasury_;
        feeBps = feeBps_;
        emit FeeSet(feeBps_, treasury_);
    }

    // merchants

    function createOffer(
        string calldata name,
        string calldata uri,
        uint96 price,
        uint16 commissionBps,
        uint96 maxCommission,
        uint96 dailyCap,
        uint32 hold,
        address payout,
        uint256 merchantId
    ) external returns (uint256 id) {
        _checkTerms(price, commissionBps, hold);
        if (bytes(name).length == 0 || bytes(name).length > 80) revert BadInput();
        if (merchantId != 0 && identity.ownerOf(merchantId) != msg.sender) revert NotIdentityOwner();

        id = ++offerCount;
        Offer storage o = _offers[id];
        o.merchant = msg.sender;
        o.payout = payout == address(0) ? msg.sender : payout;
        o.price = price;
        o.commissionBps = commissionBps;
        o.maxCommission = maxCommission;
        o.dailyCap = dailyCap;
        o.hold = hold;
        o.active = true;
        o.merchantId = merchantId;
        o.name = name;
        o.uri = uri;
        _offersOf[msg.sender].push(id);

        emit OfferCreated(id, msg.sender, merchantId, price, commissionBps, name);
    }

    /// New terms apply to future sales only. Every sale keeps the numbers it was made with.
    function updateOffer(uint256 id, uint96 price, uint16 commissionBps, uint96 maxCommission, uint96 dailyCap, uint32 hold, bool active)
        external
    {
        Offer storage o = _offers[id];
        if (o.merchant != msg.sender) revert NotMerchant();
        _checkTerms(price, commissionBps, hold);
        o.price = price;
        o.commissionBps = commissionBps;
        o.maxCommission = maxCommission;
        o.dailyCap = dailyCap;
        o.hold = hold;
        o.active = active;
        emit OfferUpdated(id, price, commissionBps, maxCommission, dailyCap, hold, active);
    }

    /// Bans apply to every offer of the calling merchant, effective on the next sale.
    function setBanned(uint256 affId, bool isBanned) external {
        banned[msg.sender][affId] = isBanned;
        emit Banned(msg.sender, affId, isBanned);
    }

    // affiliates

    function setRebate(uint256 affId, uint16 bps) external {
        if (identity.ownerOf(affId) != msg.sender) revert NotIdentityOwner();
        if (bps > 10_000) revert BadInput();
        rebateBps[affId] = bps;
        emit RebateSet(affId, bps);
    }

    // buying

    /// Pays with a normal approval. `maxPrice` protects the buyer if the merchant changes the price.
    function buy(uint256 offerId, uint256 affId, uint96 maxPrice) external nonReentrant returns (uint256) {
        Offer storage o = _offers[offerId];
        if (o.price > maxPrice) revert PriceChanged();
        token.safeTransferFrom(msg.sender, address(this), o.price);
        return _settle(offerId, affId, msg.sender);
    }

    /// Gasless buy with tUSD8's EIP-3009 authorization. Anyone can relay it.
    /// The authorization nonce commits to this contract, the offer and the affiliate, so a relayer
    /// cannot point the payment at another offer or swap in their own referral.
    function buyWithAuthorization(
        uint256 offerId,
        uint256 affId,
        address buyer,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 salt,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant returns (uint256) {
        Offer storage o = _offers[offerId];
        bytes32 nonce = saleNonce(offerId, affId, buyer, salt);
        IERC3009(address(token)).receiveWithAuthorization(buyer, address(this), o.price, validAfter, validBefore, nonce, v, r, s);
        return _settle(offerId, affId, buyer);
    }

    function saleNonce(uint256 offerId, uint256 affId, address buyer, bytes32 salt) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), offerId, affId, buyer, salt));
    }

    // after the sale

    function release(uint256 saleId) public nonReentrant {
        Sale storage s = sales[saleId];
        if (s.state != State.Held) revert NotHeld();
        if (block.timestamp < s.releaseAt) revert StillHeld();
        _payCommission(saleId, s);
    }

    function releaseMany(uint256[] calldata ids) external {
        for (uint256 i; i < ids.length; i++) {
            Sale storage s = sales[ids[i]];
            if (s.state == State.Held && block.timestamp >= s.releaseAt) release(ids[i]);
        }
    }

    /// Merchant refunds a sale while its commission is still held. The buyer gets the full price:
    /// the held commission comes back from escrow and the merchant sends the rest.
    function refund(uint256 saleId) external nonReentrant {
        Sale storage s = sales[saleId];
        if (_offers[s.offerId].merchant != msg.sender) revert NotMerchant();
        if (s.state != State.Held) revert NotHeld();
        if (block.timestamp >= s.releaseAt) revert HoldOver();

        s.state = State.Refunded;
        pendingOf[s.affId] -= s.commission;
        uint96 fromMerchant = s.price - s.commission;
        if (fromMerchant > 0) token.safeTransferFrom(msg.sender, address(this), fromMerchant);
        token.safeTransfer(s.buyer, s.price);
        emit Refunded(saleId, s.buyer, s.price, s.commission);
    }

    // views

    function quote(uint256 offerId, uint256 affId) public view returns (Quote memory q) {
        Offer storage o = _offers[offerId];
        q.price = o.price;
        q.toMerchant = o.price;
        if (affId == 0) return q;

        uint96 c = uint96((uint256(o.price) * o.commissionBps) / 10_000);
        if (o.maxCommission != 0 && c > o.maxCommission) c = o.maxCommission;
        if (o.dailyCap != 0) {
            uint96 used = commissionOnDay[offerId][affId][block.timestamp / 1 days];
            uint96 left = used >= o.dailyCap ? 0 : o.dailyCap - used;
            if (c > left) c = left;
        }
        q.commission = c;
        q.toMerchant = o.price - c;
        q.fee = uint96((uint256(c) * feeBps) / 10_000);
        q.rebate = uint96((uint256(c - q.fee) * rebateBps[affId]) / 10_000);
        q.toAffiliate = c - q.fee - q.rebate;
        q.releaseAt = o.hold == 0 ? uint64(block.timestamp) : uint64(block.timestamp + o.hold);
    }

    /// Why a referral would be rejected, or "" if it is fine. Lets checkouts fall back to a direct sale.
    function referralProblem(uint256 offerId, uint256 affId, address buyer) external view returns (string memory) {
        if (affId == 0) return "";
        Offer storage o = _offers[offerId];
        address aff = _affiliateOwner(affId);
        if (aff == address(0)) return "unknown affiliate";
        if (banned[o.merchant][affId]) return "affiliate banned by merchant";
        if (aff == buyer || aff == o.merchant || aff == o.payout) return "self-referral";
        return "";
    }

    function offer(uint256 id) external view returns (Offer memory) {
        return _offers[id];
    }

    function offersOf(address merchant) external view returns (uint256[] memory) {
        return _offersOf[merchant];
    }

    function salesOfAffiliate(uint256 affId) external view returns (uint256[] memory) {
        return _salesOfAff[affId];
    }

    function salesOfBuyer(address buyer) external view returns (uint256[] memory) {
        return _salesOfBuyer[buyer];
    }

    function salesOfOffer(uint256 offerId) external view returns (uint256[] memory) {
        return _salesOfOffer[offerId];
    }

    // owner

    function setFee(uint16 bps, address treasury_) external onlyOwner {
        if (bps > MAX_FEE_BPS || treasury_ == address(0)) revert BadInput();
        feeBps = bps;
        treasury = treasury_;
        emit FeeSet(bps, treasury_);
    }

    // internals

    function _settle(uint256 offerId, uint256 affId, address buyer) private returns (uint256 saleId) {
        Offer storage o = _offers[offerId];
        if (!o.active) revert OfferClosed();

        address aff;
        if (affId != 0) {
            aff = _affiliateOwner(affId);
            if (aff == address(0)) revert UnknownAffiliate();
            if (banned[o.merchant][affId]) revert AffiliateBanned();
            if (aff == buyer || aff == o.merchant || aff == o.payout) revert SelfReferral();
        }

        Quote memory q = quote(offerId, affId);
        saleId = ++saleCount;
        Sale storage s = sales[saleId];
        s.offerId = offerId;
        s.buyer = buyer;
        s.affId = affId;
        s.affiliate = aff;
        s.price = q.price;
        s.commission = q.commission;
        s.fee = q.fee;
        s.rebate = q.rebate;
        s.at = uint64(block.timestamp);
        s.releaseAt = q.releaseAt;

        o.sold++;
        revenueOf[o.merchant] += q.price;
        _salesOfBuyer[buyer].push(saleId);
        _salesOfOffer[offerId].push(saleId);

        if (q.toMerchant > 0) token.safeTransfer(o.payout, q.toMerchant);

        if (affId != 0) {
            _salesOfAff[affId].push(saleId);
            salesCountOf[affId]++;
            commissionOnDay[offerId][affId][block.timestamp / 1 days] += q.commission;
        }

        emit Sold(saleId, offerId, affId, buyer, aff, q.price, q.commission, q.fee, q.rebate, q.releaseAt);

        if (q.commission == 0) {
            s.state = State.Paid;
        } else if (o.hold == 0) {
            _payCommission(saleId, s);
        } else {
            s.state = State.Held;
            pendingOf[affId] += q.commission;
        }
    }

    function _payCommission(uint256 saleId, Sale storage s) private {
        if (s.state == State.Held) pendingOf[s.affId] -= s.commission;
        s.state = State.Paid;
        uint96 toAff = s.commission - s.fee - s.rebate;
        paidOut[s.affId] += toAff;
        if (toAff > 0) token.safeTransfer(s.affiliate, toAff);
        if (s.rebate > 0) token.safeTransfer(s.buyer, s.rebate);
        if (s.fee > 0) token.safeTransfer(treasury, s.fee);
        emit Released(saleId, s.affId, toAff);
    }

    function _affiliateOwner(uint256 affId) private view returns (address) {
        try identity.ownerOf(affId) returns (address a) {
            return a;
        } catch {
            return address(0);
        }
    }

    function _checkTerms(uint96 price, uint16 commissionBps, uint32 hold) private pure {
        if (price == 0 || commissionBps > MAX_COMMISSION_BPS || hold > MAX_HOLD) revert BadInput();
    }
}
