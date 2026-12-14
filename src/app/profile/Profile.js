import { useState, useContext, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import SubjectContext from "../../context/subject/SubjectContext";
import AlertContext from "../../context/alert/AlertContext";
import AuthContext from "../../context/auth/AuthContext";
import useSingleFlight from "../../hooks/useSingleFlight";
import "./Profile.css";

const LAST_ACTIVE_SUBJECT_ID_KEY = "lastActiveSubjectId";

const Profile = () => {
  const navigate = useNavigate();
  const { activeSubject } = useContext(SubjectContext);
  const { showAlert } = useContext(AlertContext);
  const { user: storedUser, setUser } = useContext(AuthContext);
  const isTeacher = storedUser?.role === "teacher";

  const [activeTab, setActiveTab] = useState("profile");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [preferences, setPreferences] = useState({
    defaultMode: "manual",
    threshold: 75,
  });

  const [profile, setProfile] = useState({
    name: storedUser?.name || "",
    email: storedUser?.email || "",
    department: storedUser?.department || "",
    institution: storedUser?.institution || "",
    role: storedUser?.role
      ? `${storedUser.role.charAt(0).toUpperCase()}${storedUser.role.slice(1)}`
      : "User",
    avatar: storedUser?.avatar || "https://i.pravatar.cc/150",
  });

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const [passwordSaving, setPasswordSaving] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);

  const handleChangePassword = useSingleFlight(async (e) => {
    e.preventDefault();

    if (passwordSaving) return;

    const { currentPassword, newPassword, confirmPassword } = passwordForm;

    if (!currentPassword || !newPassword || !confirmPassword) {
      showAlert(
        "Missing fields",
        "Please fill in all password fields.",
        "danger",
      );
      return;
    }

    if (newPassword.length < 8) {
      showAlert(
        "Invalid password",
        "Your new password must be at least 8 characters long.",
        "danger",
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      showAlert(
        "Password mismatch",
        "The new passwords do not match.",
        "danger",
      );
      return;
    }

    setPasswordSaving(true);

    try {
      const token = localStorage.getItem("token");

      const res = await fetch(
        `${process.env.REACT_APP_BACKEND_URL}api/users/me/password`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            currentPassword,
            newPassword,
          }),
        },
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to change password.");
      }

      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });

      showAlert(
        "Password updated",
        "Your password has been changed successfully.",
        "success",
      );
    } catch (err) {
      console.error("CHANGE PASSWORD ERROR:", err);

      showAlert(
        "Unable to change password",
        err.message || "Please try again.",
        "danger",
      );
    } finally {
      setPasswordSaving(false);
    }
  });

  const handleAvatarChange = useSingleFlight(async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";

    if (!file) return;

    const previewUrl = URL.createObjectURL(file);
    const previousAvatar = profile.avatar;
    setProfile((prev) => ({ ...prev, avatar: previewUrl }));
    setAvatarUploading(true);

    try {
      const token = localStorage.getItem("token");
      const formData = new FormData();
      formData.append("avatar", file);

      const res = await fetch(
        `${process.env.REACT_APP_BACKEND_URL}api/users/me/avatar`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        },
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update photo");

      setProfile((prev) => ({
        ...prev,
        avatar: data.avatar,
      }));
      setUser({ ...(storedUser || {}), ...data });
      showAlert("Updated", "Profile photo updated", "success");
    } catch (err) {
      console.error("PROFILE PHOTO UPLOAD ERROR:", err);
      setProfile((prev) => ({ ...prev, avatar: previousAvatar }));
      showAlert("Failed", err.message || "Failed to update photo", "danger");
    } finally {
      URL.revokeObjectURL(previewUrl);
      setAvatarUploading(false);
    }
  });

  const handleSave = useSingleFlight(async () => {
    if (!profile.institution.trim()) {
      showAlert(
        "Institution required",
        "Enter your institution before saving.",
        "danger",
      );
      return;
    }

    setProfileSaving(true);
    try {
      const token = localStorage.getItem("token");

      const res = await fetch(
        `${process.env.REACT_APP_BACKEND_URL}api/users/me`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: profile.name,
            department: profile.department,
            institution: profile.institution.trim(),
            defaultMode: preferences.defaultMode,
            defaultThreshold: preferences.threshold,
          }),
        },
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setUser({ ...(storedUser || {}), ...data });
      setProfile((prev) => ({
        ...prev,
        avatar: data.avatar || prev.avatar,
      }));

      showAlert("Updated", "Your profile has been updated", "primary");
    } catch (err) {
      console.error(err);
      showAlert(
        "Failed",
        err.message || "Failed to update your profile",
        "danger",
      );
    } finally {
      setProfileSaving(false);
    }
  });

  const handleBackToDashboard = () => {
    const activeSubjectId =
      activeSubject?.subject_id ||
      localStorage.getItem(LAST_ACTIVE_SUBJECT_ID_KEY);

    if (activeSubjectId && storedUser?.id) {
      navigate(`/${storedUser.id}/${activeSubjectId}/dashboard`);
    } else {
      navigate(storedUser?.id ? `/${storedUser.id}` : "/");
    }
  };

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const token = localStorage.getItem("token");

        const res = await fetch(
          `${process.env.REACT_APP_BACKEND_URL}api/users/me`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );

        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        setProfile({
          name: data.name || "",
          email: data.email || "",
          department: data.department || "",
          institution: data.institution || "",
          role: data.role,
          avatar: data.avatar || "https://i.pravatar.cc/150",
        });
        setPreferences({
          defaultMode: "manual",
          threshold: data.default_threshold ?? 75,
        });
        setUser({ ...(storedUser || {}), ...data });
      } catch (err) {
        console.error(err);
      }
    };

    fetchProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="container-fluid profile-page">
      <div className="profile-layout">
        <aside className="profile-sidebar">
          <button
            className={activeTab === "profile" ? "active" : ""}
            onClick={() => setActiveTab("profile")}
          >
            Profile
          </button>

          <button
            className={activeTab === "preferences" ? "active" : ""}
            onClick={() => setActiveTab("preferences")}
          >
            Preferences
          </button>

          <button
            className={activeTab === "activity" ? "active" : ""}
            onClick={() => setActiveTab("activity")}
          >
            Activity
          </button>
        </aside>

        <section className="profile-content">
          {activeTab === "profile" && (
            <>
              <h2>My Profile</h2>
              <p className="text-muted">
                Review and update your personal information.
              </p>

              <div className="avatar-section">
                <img src={profile.avatar} alt="profile" />
                <label
                  className={`avatar-upload-btn ${
                    avatarUploading ? "avatar-upload-btn-disabled" : ""
                  }`}
                >
                  {avatarUploading ? "Uploading..." : "Change Photo"}
                  <input
                    type="file"
                    hidden
                    accept="image/jpeg,image/png,image/webp"
                    disabled={avatarUploading}
                    onChange={handleAvatarChange}
                  />
                </label>
              </div>

              <div className="form-group">
                <label>Full Name</label>
                <input
                  value={profile.name}
                  onChange={(e) =>
                    setProfile({ ...profile, name: e.target.value })
                  }
                />
              </div>

              <div className="form-group">
                <label>Email</label>
                <input value={profile.email} disabled />
              </div>

              <div className="form-group">
                <label>Role</label>
                <input value={profile.role} disabled />
              </div>

              <div className="form-group">
                <label>Department</label>
                <input
                  value={profile.department}
                  readOnly={!isTeacher}
                  onChange={(e) =>
                    setProfile({ ...profile, department: e.target.value })
                  }
                />
              </div>

              <div className="form-group">
                <label>Institution</label>
                <input
                  value={profile.institution}
                  readOnly={!isTeacher}
                  required
                  onChange={(e) =>
                    setProfile({ ...profile, institution: e.target.value })
                  }
                />
              </div>

              <button
                className="btn btn-outline-secondary mx-2"
                onClick={handleBackToDashboard}
              >
                Back to dashboard
              </button>
              <button
                className="btn btn-primary mx-2"
                onClick={handleSave}
                disabled={avatarUploading || profileSaving}
              >
                {profileSaving ? "Saving…" : "Save Changes"}
              </button>

              <div className="password-section">
                <div className="password-section-heading">
                  <div>
                    <h3>Change Password</h3>
                    <p className="text-muted">
                      Keep your account secure by updating your password.
                    </p>
                  </div>
                  <i className="fa-solid fa-shield-halved password-section-icon"></i>
                </div>

                <form onSubmit={handleChangePassword}>
                  <div className="form-group">
                    <label htmlFor="currentPassword">Current Password</label>
                    <input
                      id="currentPassword"
                      type="password"
                      autoComplete="current-password"
                      value={passwordForm.currentPassword}
                      onChange={(e) =>
                        setPasswordForm((prev) => ({
                          ...prev,
                          currentPassword: e.target.value,
                        }))
                      }
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="newPassword">New Password</label>
                    <input
                      id="newPassword"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={128}
                      value={passwordForm.newPassword}
                      onChange={(e) =>
                        setPasswordForm((prev) => ({
                          ...prev,
                          newPassword: e.target.value,
                        }))
                      }
                      required
                    />
                    <small className="text-muted">
                      Use at least 8 characters.
                    </small>
                  </div>

                  <div className="form-group">
                    <label htmlFor="confirmPassword">
                      Confirm New Password
                    </label>
                    <input
                      id="confirmPassword"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={128}
                      value={passwordForm.confirmPassword}
                      onChange={(e) =>
                        setPasswordForm((prev) => ({
                          ...prev,
                          confirmPassword: e.target.value,
                        }))
                      }
                      required
                    />
                  </div>

                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={passwordSaving}
                  >
                    {passwordSaving
                      ? "Updating Password..."
                      : "Update Password"}
                  </button>
                </form>
              </div>
            </>
          )}

          {activeTab === "preferences" && (
            <>
              <h2>Preferences</h2>
              <p className="text-muted">
                {isTeacher
                  ? "Default settings for your classroom workflow."
                  : "Personal viewing preferences for your attendance dashboard."}
              </p>

              {isTeacher && (
                <div className="form-group">
                  <label>Default Attendance Mode</label>
                  <select
                    value={preferences.defaultMode}
                    onChange={(e) =>
                      setPreferences({
                        ...preferences,
                        defaultMode: e.target.value,
                      })
                    }
                  >
                    <option value="manual">Manual</option>
                  </select>
                </div>
              )}

              <div className="form-group">
                <label>
                  {isTeacher
                    ? "Attendance Warning Threshold (%)"
                    : "Attendance Alert Threshold (%)"}
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={preferences.threshold}
                  onChange={(e) =>
                    setPreferences({
                      ...preferences,
                      threshold: Number(e.target.value),
                    })
                  }
                />
              </div>

              <button
                className="btn btn-outline-secondary mx-2"
                onClick={handleBackToDashboard}
              >
                Back to dashboard
              </button>

              <button
                className="btn btn-primary"
                onClick={handleSave}
                disabled={avatarUploading || profileSaving}
              >
                {profileSaving ? "Saving…" : "Save Preferences"}
              </button>
            </>
          )}

          {activeTab === "activity" && (
            <>
              <h2>Activity</h2>
              <p className="text-muted">A quick summary of your account.</p>

              <div className="activity-card">
                <p>
                  <strong>Last Active Subject:</strong>{" "}
                  {activeSubject ? activeSubject.name : "None"}
                </p>
                <p>
                  <strong>Account Type:</strong> {profile.role}
                </p>
                <p>
                  <strong>Email:</strong> {profile.email || "Not available"}
                </p>
                <p>
                  <strong>Department:</strong>{" "}
                  {profile.department || "Not provided"}
                </p>
              </div>

              <button
                className="btn btn-outline-secondary mx-2"
                onClick={handleBackToDashboard}
              >
                Back to dashboard
              </button>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default Profile;
