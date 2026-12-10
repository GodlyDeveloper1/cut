// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

// Identity registry for affiliates and merchants, shaped after ERC-8004.
// There is no canonical 8004 registry on Aevum testnet yet, so we ship one.
// Each id is an NFT whose tokenURI points at a registration file (name, site, agent card...).
contract CutIdentity is ERC721 {
    struct MetadataEntry {
        string key;
        bytes value;
    }

    uint256 public totalAgents;
    mapping(uint256 => string) private _uri;
    mapping(uint256 => mapping(string => bytes)) private _meta;

    event Registered(uint256 indexed agentId, string tokenURI, address indexed owner);
    event URIUpdated(uint256 indexed agentId, string newURI, address indexed updatedBy);
    event MetadataSet(uint256 indexed agentId, string indexed indexedKey, string key, bytes value);

    error NotOwner();

    constructor() ERC721("Cut Identity", "CUTID") {}

    function register(string calldata tokenURI_) external returns (uint256 id) {
        id = _mintId(tokenURI_);
    }

    function register(string calldata tokenURI_, MetadataEntry[] calldata metadata) external returns (uint256 id) {
        id = _mintId(tokenURI_);
        for (uint256 i; i < metadata.length; i++) {
            _meta[id][metadata[i].key] = metadata[i].value;
            emit MetadataSet(id, metadata[i].key, metadata[i].key, metadata[i].value);
        }
    }

    function setAgentURI(uint256 id, string calldata newURI) external {
        if (ownerOf(id) != msg.sender) revert NotOwner();
        _uri[id] = newURI;
        emit URIUpdated(id, newURI, msg.sender);
    }

    function setMetadata(uint256 id, string calldata key, bytes calldata value) external {
        if (ownerOf(id) != msg.sender) revert NotOwner();
        _meta[id][key] = value;
        emit MetadataSet(id, key, key, value);
    }

    function getMetadata(uint256 id, string calldata key) external view returns (bytes memory) {
        return _meta[id][key];
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return _uri[id];
    }

    function _mintId(string calldata uri) private returns (uint256 id) {
        id = ++totalAgents;
        _safeMint(msg.sender, id);
        _uri[id] = uri;
        emit Registered(id, uri, msg.sender);
    }
}
