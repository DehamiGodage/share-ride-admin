
export const MIN_LENGTH = 12;
export const MAX_BYTES = 72;

export function getPasswordBytes(password) {
  return new TextEncoder().encode(password).length;
}

export function checkPasswordPolicy(password) {
  if (
    typeof password !== "string" ||
    password.length < MIN_LENGTH
  ) {
    return `Password must be at least ${MIN_LENGTH} characters.`;
  }

  if (getPasswordBytes(password) > MAX_BYTES) {
    return `Password must be ${MAX_BYTES} UTF-8 bytes or fewer.`;
  }

  return null;
}

export function passwordStrength(password) {
  if (!password) {
    return {
      score: 0,
      label: "",
      ok: false,
      note: "",
    };
  }

  const problem = checkPasswordPolicy(password);

  if (problem) {
    return {
      score: 1,
      label: "Invalid",
      ok: false,
      note: problem,
    };
  }

  const variety = [
    /[a-z]/,
    /[A-Z]/,
    /[0-9]/,
    /[^A-Za-z0-9]/,
  ].filter((pattern) => pattern.test(password)).length;

  const commonPattern =
    /^(.)\1+$/.test(password) ||
    /(password|123456|qwerty|shareride)/i.test(password);

  if (commonPattern) {
    return {
      score: 1,
      label: "Weak",
      ok: true,
      note: "Avoid common words and repeated characters.",
    };
  }

  let score = 2;

  if (password.length >= 16 || variety >= 3) {
    score = 3;
  }

  if (password.length >= 16 && variety >= 3) {
    score = 4;
  }

  const labels = ["", "Weak", "Fair", "Good", "Strong"];

  return {
    score,
    label: labels[score],
    ok: true,
    note:
      score < 4
        ? "Consider using a longer, more varied password."
        : "",
  };
}
