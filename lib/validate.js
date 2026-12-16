'use strict';
// Input validation. Each function returns { value } or { errors: {field: msg} }.
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) &&
  new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

function credentials(b) {
  const errors = {};
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) errors.email = 'Enter a valid email address.';
  if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) errors.password = 'Use 8 to 200 characters.';
  return Object.keys(errors).length ? { errors } : { value: { email, password: b.password } };
}

function prediction(b) {
  const errors = {};
  const statement = typeof b.statement === 'string' ? b.statement.trim() : '';
  if (statement.length < 5 || statement.length > 280) errors.statement = 'Write 5 to 280 characters. Make it something that will clearly be true or false.';
  const confidence = Number(b.confidence);
  if (!Number.isInteger(confidence) || confidence < 1 || confidence > 99) errors.confidence = 'Confidence must be a whole number from 1 to 99.';
  if (!isDate(b.deadline)) errors.deadline = 'Choose a valid date.';
  let tags = [];
  if (b.tags !== undefined) {
    if (!Array.isArray(b.tags) || b.tags.length > 5) errors.tags = 'Use at most 5 tags.';
    else {
      tags = [...new Set(b.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))];
      if (tags.some((t) => t.length > 24 || !/^[\p{L}\p{N}_-]+$/u.test(t))) errors.tags = 'Tags: letters, numbers, - or _, up to 24 characters.';
    }
  }
  const reasoning = b.reasoning === undefined ? '' : String(b.reasoning).trim();
  if (reasoning.length > 1000) errors.reasoning = 'Keep reasoning under 1000 characters.';
  return Object.keys(errors).length ? { errors } : { value: { statement, confidence, deadline: b.deadline, tags, reasoning } };
}

module.exports = { credentials, prediction, isDate };