import { WalletProvider } from "./lib/wallet";
import { Footer, Nav, useRoute } from "./components/ui";
import Landing from "./pages/Landing";
import Offers from "./pages/Offers";
import Buy from "./pages/Buy";
import Earn from "./pages/Earn";
import Sell from "./pages/Sell";
import Try from "./pages/Try";
import Agents from "./pages/Agents";
import Docs from "./pages/Docs";
import Deploy from "./pages/Deploy";
import Proof from "./pages/Proof";

function Page({ route }: { route: string }) {
  const offer = /^\/o\/(\d+)/.exec(route);
  if (offer) return <Buy offerId={Number(offer[1])} />;
  switch (route) {
    case "/offers":
      return <Offers />;
    case "/earn":
      return <Earn />;
    case "/sell":
      return <Sell />;
    case "/try":
      return <Try />;
    case "/agents":
      return <Agents />;
    case "/docs":
      return <Docs />;
    case "/deploy":
      return <Deploy />;
    case "/proof":
      return <Proof />;
    default:
      return <Landing />;
  }
}

export default function App() {
  const route = useRoute();
  return (
    <WalletProvider>
      <Nav route={route} />
      <main key={route + window.location.hash}>
        <Page route={route} />
      </main>
      <Footer />
    </WalletProvider>
  );
}
