export async function adminRequest(path, method = "GET", body, options = {}) {
  const response = await fetch(
    `${process.env.REACT_APP_BACKEND_URL}api/admin/${path}`,
    {
      method,
      ...options,
      headers: {
        Authorization: `Bearer ${localStorage.getItem("adminToken")}`,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      "The administration service is unavailable. Please try again.",
    );
  }
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}
