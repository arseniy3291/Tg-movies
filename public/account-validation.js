(function(root) {
  const rules = value => [value.length >= 7, /[a-z]/.test(value), /[A-Z]/.test(value), /[0-9]/.test(value), /[^A-Za-z0-9\s]/.test(value)];
  const api = {
    passwordRules: rules,
    strongPassword: value => rules(value).every(Boolean),
    validNickname: value => /^[A-Za-zА-Яа-яЁё0-9_]{3,24}$/.test(value),
  };
  if (typeof module === 'object') module.exports = api;
  else root.CinegramValidation = api;
})(typeof window === 'object' ? window : globalThis);
