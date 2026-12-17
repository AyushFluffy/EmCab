/** Card checks done in the browser. The full number never leaves this page. */
export function cardBrand(num) {
  const n = num.replace(/\D/g, '');
  if (/^4/.test(n)) return 'visa';
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(n)) return 'mastercard';
  if (/^3[47]/.test(n)) return 'amex';
  if (/^(60|65|81|82|508)/.test(n)) return 'rupay';
  return 'card';
}

export function luhn(num) {
  const d = num.replace(/\D/g, '');
  if (d.length < 12 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let x = Number(d[d.length - 1 - i]);
    if (i % 2) x = x * 2 > 9 ? x * 2 - 9 : x * 2;
    sum += x;
  }
  return sum % 10 === 0;
}

/** "MM/YY" in the future (this month counts). */
export function validExpiry(v) {
  const m = /^(\d{2})\/(\d{2})$/.exec(v);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return false;
  const now = new Date();
  const y = 2000 + Number(m[2]);
  return y > now.getFullYear() || (y === now.getFullYear() && Number(m[1]) >= now.getMonth() + 1);
}

export const groupDigits = (v, amex) => {
  const d = v.replace(/\D/g, '').slice(0, amex ? 15 : 19);
  return amex ? d.replace(/^(\d{0,4})(\d{0,6})(\d{0,5}).*/, (_, a, b, c) => [a, b, c].filter(Boolean).join(' ')) : d.replace(/(\d{4})(?=\d)/g, '$1 ');
};

export const BRAND_LABEL = { visa: 'Visa', mastercard: 'Mastercard', rupay: 'RuPay', amex: 'American Express', card: 'Card' };
