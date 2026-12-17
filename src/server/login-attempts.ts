const WINDOW_MS = 15 * 60 * 1000;
const IP_LIMIT = 20;
const EMAIL_LIMIT = 10;

type Failure = { ip: string; email: string; at: number };
const failures: Failure[] = [];

function prune(now: number) {
  const cutoff = now - WINDOW_MS;
  for (let i = failures.length - 1; i >= 0; i--) {
    if (failures[i]!.at < cutoff) failures.splice(i, 1);
  }
}

export function resetLoginAttempts() {
  failures.length = 0;
}

export function loginDenied(ip: string, email: string, now = Date.now()) {
  prune(now);
  const ipCount = failures.filter((item) => item.ip === ip).length;
  const emailCount = failures.filter((item) => item.email === email).length;
  return ipCount >= IP_LIMIT || emailCount >= EMAIL_LIMIT;
}

export function noteLoginFailure(ip: string, email: string, now = Date.now()) {
  prune(now);
  failures.push({ ip, email, at: now });
}

export function noteLoginSuccess(email: string) {
  for (let i = failures.length - 1; i >= 0; i--) {
    if (failures[i]!.email === email) failures.splice(i, 1);
  }
}

export const LOGIN_LOCK_MESSAGE = "잠시 후 다시 시도해 주세요";
