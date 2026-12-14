import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AlertContext from "../../context/alert/AlertContext";
import AdminLogin from "../../app/admin/AdminLogin";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate }), {
  virtual: true,
});

beforeEach(() => {
  localStorage.clear();
  mockNavigate.mockClear();
});

function submitLogin() {
  const showAlert = jest.fn();
  render(
    <AlertContext.Provider value={{ showAlert }}>
      <AdminLogin />
    </AlertContext.Provider>,
  );
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "admin@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "test-only" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  return showAlert;
}

test("plain-text proxy errors show an actionable message without storing a session", async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status: 504,
    json: async () => {
      throw new SyntaxError(
        "Unexpected token P, Proxy error is not valid JSON",
      );
    },
  });
  const showAlert = submitLogin();
  await waitFor(() =>
    expect(showAlert).toHaveBeenCalledWith(
      "Login Failed",
      "The login service is unavailable. Check that the backend is running, then try again.",
      "danger",
    ),
  );
  expect(localStorage.getItem("adminToken")).toBeNull();
  expect(mockNavigate).not.toHaveBeenCalled();
});

test("API credential errors retain their original message", async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    json: async () => ({ error: "Invalid admin credentials" }),
  });
  const showAlert = submitLogin();
  await waitFor(() =>
    expect(showAlert).toHaveBeenCalledWith(
      "Login Failed",
      "Invalid admin credentials",
      "danger",
    ),
  );
  expect(mockNavigate).not.toHaveBeenCalled();
});

test("successful admin login stores the session and opens the dashboard", async () => {
  const user = { id: "admin", role: "admin", email: "admin@example.test" };
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ token: "test-token", user }),
  });
  submitLogin();
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/admin"));
  expect(localStorage.getItem("adminToken")).toBe("test-token");
  expect(JSON.parse(localStorage.getItem("adminUser"))).toEqual(user);
});
