import { randomInt } from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateOtp(): string {
  let result = "";
  for (let i = 0; i < 8; i++) {
    result += ALPHABET[randomInt(0, ALPHABET.length)];
  }
  return result;
}
