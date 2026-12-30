// The passcode screen, shown only when the tracker runs online.

import { api, clearCache } from './data.js';
import { ambient, esc, $ } from './ui.js';

export function showSignIn(view, onDone) {
  clearCache();
  ambient(null);
  view.innerHTML = `<form class="signin">
    <img src="/icons/icon.svg" alt="" width="84" height="84">
    <h1>TV Tracker</h1>
    <p>Enter your passcode to open your library.</p>
    <input type="text" name="username" autocomplete="username" value="TV Tracker" hidden>
    <label><span class="sr">Passcode</span><input id="pass" type="password" name="password" autocomplete="current-password" placeholder="Passcode" required></label>
    <p class="signin-error" role="alert"></p>
    <button class="btn primary">Open</button>
  </form>`;
  const form = $('form', view);
  const error = $('.signin-error', form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('button', form);
    button.disabled = true;
    error.textContent = '';
    try {
      await api('/session', 'POST', { passcode: $('#pass', form).value });
      onDone();
    } catch (err) {
      error.innerHTML = esc(err.message);
      button.disabled = false;
      $('#pass', form).select();
    }
  });
  $('#pass', form).focus();
}
