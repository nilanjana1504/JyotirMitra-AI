import { NavLink } from "react-router-dom";

const links = [
  { name: "Home", path: "/" },
  { name: "Smart Reader", path: "/reader" },
  { name: "Explore", path: "/explore" },
  { name: "Find Object", path: "/find-object" },
  { name: "History", path: "/history" },
];

function Logo({ className = "h-10 w-10" }) {
  return (
    <svg
      className={className}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="jm-grad" x1="0" y1="0" x2="40" y2="40">
          <stop offset="0" stopColor="#1FA198" />
          <stop offset="1" stopColor="#0F5E59" />
        </linearGradient>
      </defs>

      {/* badge */}
      <rect width="40" height="40" rx="12" fill="url(#jm-grad)" />

      {/* light rays */}
      <g stroke="#fff" strokeWidth="2" strokeLinecap="round">
        <line x1="20" y1="6" x2="20" y2="10" />
        <line x1="11.5" y1="8.5" x2="13.5" y2="11.5" />
        <line x1="28.5" y1="8.5" x2="26.5" y2="11.5" />
      </g>

      {/* eye outline */}
      <path
        d="M7 23 C12 15, 28 15, 33 23 C28 31, 12 31, 7 23 Z"
        stroke="#fff"
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* spark pupil */}
      <path
        d="M20 17.5 L21.8 21.2 L25.5 23 L21.8 24.8 L20 28.5 L18.2 24.8 L14.5 23 L18.2 21.2 Z"
        fill="#fff"
      />
    </svg>
  );
}

function Navbar() {
  return (
    <nav className="sticky top-0 z-50 bg-[#EDE5F1]/95 backdrop-blur-md border-b border-[#DCD0E4] px-5 sm:px-8 py-4 shadow-sm">

      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">

        {/* BRAND NAME */}
        <NavLink
          to="/"
          className="flex items-center gap-2.5 text-2xl font-extrabold tracking-tight text-[#30223E]"
        >
          <Logo className="h-10 w-10 shrink-0 drop-shadow-sm" />

          <span>
            Jyotir<span className="text-[#187F78]">Mitra</span>
            <span className="text-sm font-semibold ml-1">AI</span>
          </span>
        </NavLink>

        {/* NAVIGATION LINKS */}
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">

          {links.map((link) => (
            <NavLink
              key={link.path}
              to={link.path}
              end={link.path === "/"}
              className={({ isActive }) =>
                `relative text-sm font-semibold transition-all duration-300 ${
                  isActive
                    ? "text-[#187F78]"
                    : "text-[#51445F] hover:text-[#187F78]"
                }`
              }
            >
              {({ isActive }) => (
                <span className="relative pb-2">
                  {link.name}

                  {isActive && (
                    <span className="absolute left-0 right-0 -bottom-1 h-[3px] rounded-full bg-[#187F78]" />
                  )}
                </span>
              )}
            </NavLink>
          ))}

        </div>

        {/* EMERGENCY BUTTON */}
        <NavLink
          to="/emergency"
          className="rounded-xl bg-[#A83D50] px-5 py-3 text-sm font-bold text-white shadow-md shadow-rose-900/10 hover:bg-[#8F3042] hover:-translate-y-0.5 transition duration-300"
        >
          🆘 Emergency SOS
        </NavLink>

      </div>
    </nav>
  );
}

export default Navbar;