import { BrowserRouter, Routes, Route } from "react-router-dom";
import Navbar from "./components/Navbar.jsx";
import Home from "./pages/home.jsx";
import Reader from "./pages/reader.jsx";
import Explore from "./pages/explore.jsx";
import FindObject from "./pages/findObject.jsx";
import Emergency from "./pages/emergency.jsx";
import History from "./pages/history.jsx";

function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-[#F7F3ED] text-[#30223E]">
        <Navbar />
        <main>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/reader" element={<Reader />} />
            <Route path="/explore" element={<Explore />} />
            <Route path="/find-object" element={<FindObject />} />
            <Route path="/emergency" element={<Emergency />} />
            <Route path="/history" element={<History />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
export default App;
