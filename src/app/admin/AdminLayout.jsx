import { readStoredJson } from "../../utils/session";
import { Layers, GraduationCap } from "lucide-react";
import { useState } from "react";
import { NavLink, Navigate, Outlet, useNavigate } from "react-router-dom";

import "./Admin.css";

const AdminLayout = () => {
  const navigate = useNavigate();

  const [sidebarOpen, setSidebarOpen] = useState(
    () => !window.matchMedia("(max-width: 768px)").matches,
  );

  const adminToken = localStorage.getItem("adminToken");

  const adminUser = readStoredJson("adminUser");

  // -------------------------------------------------------
  // AUTHENTICATION
  // -------------------------------------------------------

  if (!adminToken || !adminUser) {
    return <Navigate to="/admin/login" replace />;
  }

  // -------------------------------------------------------
  // LOGOUT
  // -------------------------------------------------------

  const handleLogout = () => {
    localStorage.removeItem("adminToken");

    localStorage.removeItem("adminUser");

    navigate("/admin/login", { replace: true });
  };

  return (
    <div className="admin-layout [&_input]:tw-accent-neutral-900 [&_select]:tw-accent-neutral-900 [&_.admin-sidebar_a]:tw-text-white [&_.admin-brand-label]:tw-text-white [&_.admin-user-info_span]:tw-text-white [&_.admin-logout-button]:tw-text-white">
      {/* -------------------------------------------------
          SIDEBAR
      ------------------------------------------------- */}

      <aside
        className={`admin-sidebar ${!sidebarOpen ? "max-md:tw-invisible" : ""} ${
          sidebarOpen ? "admin-sidebar-open" : "admin-sidebar-closed"
        }`}
      >
        <div className="admin-sidebar-header tw-relative">
          <button
            type="button"
            aria-label="Close navigation"
            className="tw-absolute tw-right-2 tw-top-3 tw-min-h-11 tw-min-w-11 tw-rounded-lg tw-border-0 tw-bg-neutral-800 tw-text-xl tw-text-white md:tw-hidden"
            onClick={() => setSidebarOpen(false)}
          >
            ×
          </button>
          <div className="admin-brand-mark">A</div>

          {sidebarOpen && (
            <div>
              <div className="admin-brand-name">Attendify</div>

              <div className="admin-brand-label">Administration</div>
            </div>
          )}
        </div>

        <nav
          className="admin-navigation"
          onClick={() => {
            if (window.matchMedia("(max-width: 768px)").matches)
              setSidebarOpen(false);
          }}
        >
          <NavLink
            to="/admin"
            end
            className={({ isActive }) =>
              `admin-nav-item ${isActive ? "admin-nav-active" : ""}`
            }
          >
            <span className="admin-nav-icon">▦</span>

            {sidebarOpen && <span>Dashboard</span>}
          </NavLink>

          <NavLink
            to="/admin/students"
            className={({ isActive }) =>
              `admin-nav-item ${isActive ? "admin-nav-active" : ""}`
            }
          >
            <span className="admin-nav-icon">◉</span>

            {sidebarOpen && <span>Students</span>}
          </NavLink>

          <NavLink
            to="/admin/teachers"
            className={({ isActive }) =>
              `admin-nav-item ${isActive ? "admin-nav-active" : ""}`
            }
          >
            <span className="admin-nav-icon">♙</span>

            {sidebarOpen && <span>Teachers</span>}
          </NavLink>

          <NavLink
            to="/admin/subjects"
            className={({ isActive }) =>
              `admin-nav-item ${isActive ? "admin-nav-active" : ""}`
            }
          >
            <span className="admin-nav-icon">◈</span>

            {sidebarOpen && <span>Subjects</span>}
          </NavLink>
          <NavLink
            to="/admin/programmes"
            aria-label="Programmes"
            className={({ isActive }) =>
              `admin-nav-item ${isActive ? "admin-nav-active" : ""}`
            }
          >
            <GraduationCap size={20} aria-hidden="true" />
            {sidebarOpen && <span>Programmes</span>}
          </NavLink>
          <NavLink
            to="/admin/batches"
            aria-label="Batches"
            className={({ isActive }) =>
              `admin-nav-item ${isActive ? "admin-nav-active" : ""}`
            }
          >
            <Layers size={20} aria-hidden="true" />
            {sidebarOpen && <span>Batches</span>}
          </NavLink>
        </nav>

        <div className="admin-sidebar-bottom">
          {sidebarOpen && (
            <div className="admin-user-card">
              <div className="admin-user-avatar">A</div>

              <div className="admin-user-info">
                <strong>Administrator</strong>

                <span>{adminUser.email}</span>
              </div>
            </div>
          )}

          <button className="admin-logout-button" onClick={handleLogout}>
            <span>↪</span>

            {sidebarOpen && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* -------------------------------------------------
          MAIN
      ------------------------------------------------- */}

      <div
        className={`admin-main ${
          sidebarOpen ? "admin-main-sidebar-open" : "admin-main-sidebar-closed"
        }`}
      >
        <header className="admin-topbar">
          <button
            aria-label="Toggle navigation"
            aria-expanded={sidebarOpen}
            className="admin-sidebar-toggle"
            onClick={() => setSidebarOpen((previous) => !previous)}
          >
            ☰
          </button>

          <div className="admin-topbar-title">Administration</div>
        </header>

        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
