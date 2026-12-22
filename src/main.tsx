import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { BattleConsolePage } from "./features/battle/BattleConsolePage";
import { parseBattleConsoleLocation } from "./core/battleRealtimeBridge";
import "./styles.css";

const { isBattleConsole } = parseBattleConsoleLocation({
  search: window.location.search,
  hash: window.location.hash,
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>{isBattleConsole ? <BattleConsolePage /> : <App />}</StrictMode>
);
