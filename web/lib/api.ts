export type Account = { id: string; email: string; role: "user" | "admin" };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function request(path: string, payload?: object) {
  const response = await fetch(path, payload && {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    if (response.status === 401 && path !== "/api/login") window.location.replace("/login");
    const { error } = await response.json();
    throw new ApiError(response.status, error || "Permintaan gagal. Coba lagi.");
  }
  return response;
}

export async function json<T>(path: string, payload?: object): Promise<T> {
  return (await request(path, payload)).json();
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : "Server tidak dapat dihubungi. Coba lagi.";
}
