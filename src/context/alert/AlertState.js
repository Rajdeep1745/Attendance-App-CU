import React, { useState, useCallback, useEffect, useRef } from "react";
import AlertContext from "./AlertContext";

const AlertState = (props) => {
  const [alert, setAlert] = useState(null);
  const timeout = useRef(null);
  useEffect(() => () => clearTimeout(timeout.current), []);

  const showAlert = useCallback((use, message, type) => {
    setAlert({
      msg: message,
      type: type,
      use: use,
    });

    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => {
      setAlert(null);
    }, 1500);
  }, []);

  return (
    <AlertContext.Provider value={{ alert, showAlert }}>
      {props.children}
    </AlertContext.Provider>
  );
};

export default AlertState;
