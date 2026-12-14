import { useState, useRef, useEffect, useContext } from "react";
import { NavLink, useParams } from "react-router-dom";
import AuthContext from "../../../context/auth/AuthContext";
import DeveloperModal from "../../../components/developerModal/DeveloperModal";
import ApkInstallPopover from "../../../components/apkInstall/ApkInstallPopover";

import "./Navbar.css";

const Navbar = (props) => {
  const { toggleSidebar, isSidebarOpen } = props;
  const dropdownRef = useRef(null);
  const { userId, subjectId } = useParams();
  const { user: storedUser, setUser } = useContext(AuthContext);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [devModalOpen, setDevModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const homePath = "/";

  let basePath = "";

  if (userId && subjectId) {
    basePath = `/${userId}/${subjectId}`;
  } else if (userId) {
    basePath = `/${userId}`;
  }

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <>
      <nav className="navbar custom-navbar">
        <div className="navbar-left">
          <NavLink to={homePath} className="brand">
            <img
              src="/images/logos/logoTransparent.png"
              alt="logo"
              className="brand-logo"
            />
            <span className="brand-text">Attendify</span>
          </NavLink>

          <button
            className="sidebar-toggle"
            onClick={toggleSidebar}
            aria-label="Toggle Sidebar"
          >
            {isSidebarOpen ? (
              <i className="fa-solid fa-angles-left"></i>
            ) : (
              <i className="fa-solid fa-angles-right"></i>
            )}
          </button>

          <button
            className="mobile-menu-btn"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          >
            <i className="fa-solid fa-bars"></i>
          </button>
        </div>

        <ul className="navbar-menu">
          <li>
            <NavLink
              to={basePath ? `${basePath}/dashboard` : "#"}
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""} ${
                  !subjectId ? "disabled" : ""
                }`
              }
            >
              <i className="fa-solid fa-display"></i>
              Dashboard
            </NavLink>
          </li>

          <li>
            <NavLink
              to={basePath ? `${basePath}/attendance` : "#"}
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""} ${
                  !subjectId ? "disabled" : ""
                }`
              }
            >
              <i className="fa-solid fa-clipboard-check"></i>
              Attendance
            </NavLink>
          </li>

          <li>
            <NavLink
              to={basePath ? `${basePath}/students` : "#"}
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""} ${
                  !subjectId ? "disabled" : ""
                }`
              }
            >
              <i className="fa-solid fa-child"></i>
              Students
            </NavLink>
          </li>

          <li>
            <NavLink
              to={basePath ? `${basePath}/reports` : "#"}
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""} ${
                  !subjectId ? "disabled" : ""
                }`
              }
            >
              <i className="fa-solid fa-chart-line"></i>
              Reports
            </NavLink>
          </li>
        </ul>

        <div className="navbar-right" ref={dropdownRef}>
          <ApkInstallPopover onOpen={() => setDropdownOpen(false)} />
          <div
            className="profile"
            onClick={() => setDropdownOpen((prev) => !prev)}
          >
            <img
              src={storedUser?.avatar || "https://i.pravatar.cc/40"}
              alt="profile"
              className="avatar"
            />

            {dropdownOpen && (
              <div className="dropdown">
                <h6>
                  {storedUser?.name || "User"} - {storedUser?.role || "Member"}
                </h6>
                <p>{storedUser?.email || ""}</p>
                <NavLink to="/profile" onClick={() => setDropdownOpen(false)}>
                  Profile
                </NavLink>
                <button
                  className="logout"
                  onClick={() => {
                    localStorage.removeItem("token");
                    setUser(null);
                    window.location.href = "/landing";
                  }}
                >
                  Logout
                </button>
              </div>
            )}
          </div>

          {/* <button
            className="dev-info-btn"
            onClick={() => setDevModalOpen(true)}
            title="About Developers"
          >
            <i className="fa-solid fa-code"></i>
          </button> */}
        </div>

        {mobileMenuOpen && (
          <div className="mobile-navbar-menu">
            <NavLink
              to={`${basePath}/dashboard`}
              onClick={() => setMobileMenuOpen(false)}
            >
              Dashboard
            </NavLink>

            <NavLink
              to={`${basePath}/attendance`}
              onClick={() => setMobileMenuOpen(false)}
            >
              Attendance
            </NavLink>

            <NavLink
              to={`${basePath}/students`}
              onClick={() => setMobileMenuOpen(false)}
            >
              Students
            </NavLink>

            <NavLink
              to={`${basePath}/reports`}
              onClick={() => setMobileMenuOpen(false)}
            >
              Reports
            </NavLink>
          </div>
        )}
      </nav>
      <DeveloperModal
        isOpen={devModalOpen}
        onClose={() => setDevModalOpen(false)}
      />
    </>
  );
};

export default Navbar;
