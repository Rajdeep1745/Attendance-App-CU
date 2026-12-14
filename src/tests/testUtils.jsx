import { render } from "@testing-library/react";
import AlertState from "../context/alert/AlertState";
import Alert from "../components/alert/Alert";

export function AlertTestProvider({ children }) {
  return (
    <AlertState>
      {children}
      <Alert />
    </AlertState>
  );
}

export function renderWithAlerts(ui) {
  return render(ui, { wrapper: AlertTestProvider });
}
