/* ===================================================
   LIFELINE — Login Pages JavaScript
   Shared by user-login.html & driver-login.html
   Now integrated with backend API
   =================================================== */

(function () {
  'use strict';

  // ── API base URL ──
  var API_BASE = window.location.origin;

  // ── Password Toggle ──
  function setupPasswordToggle(toggleId, inputId) {
    var toggleBtn = document.getElementById(toggleId);
    var input = document.getElementById(inputId);
    if (!toggleBtn || !input) return;

    toggleBtn.addEventListener('click', function () {
      var isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';

      var svg = toggleBtn.querySelector('svg');
      if (isPassword) {
        svg.innerHTML =
          '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path>' +
          '<path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path>' +
          '<line x1="1" y1="1" x2="23" y2="23"></line>';
      } else {
        svg.innerHTML =
          '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>' +
          '<circle cx="12" cy="12" r="3"></circle>';
      }
    });
  }

  setupPasswordToggle('toggle-user-login-pw', 'user-login-password');
  setupPasswordToggle('toggle-driver-login-pw', 'driver-login-password');

  // ── Toast Notification ──
  function showToast(message, type) {
    var existingToast = document.querySelector('.toast');
    if (existingToast) existingToast.remove();

    var toast = document.createElement('div');
    toast.className = 'toast toast--' + type;
    toast.textContent = message;
    toast.style.cssText =
      'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);' +
      'padding:14px 28px;border-radius:8px;font-family:var(--font-family);' +
      'font-size:0.92rem;font-weight:500;color:#fff;z-index:9999;' +
      'opacity:0;transition:opacity 0.3s ease;max-width:90%;text-align:center;' +
      'box-shadow:0 4px 20px rgba(0,0,0,0.2);';
    toast.style.background = type === 'success' ? '#27ae60' : '#c0392b';

    document.body.appendChild(toast);
    requestAnimationFrame(function () { toast.style.opacity = '1'; });

    setTimeout(function () {
      toast.style.opacity = '0';
      setTimeout(function () { if (toast.parentNode) toast.remove(); }, 300);
    }, 3500);
  }

  // ── Set button loading state ──
  function setLoading(btn, loading) {
    if (loading) {
      btn.disabled = true;
      btn.dataset.originalText = btn.textContent;
      btn.textContent = 'Logging in...';
      btn.style.opacity = '0.7';
    } else {
      btn.disabled = false;
      btn.textContent = btn.dataset.originalText || 'Login';
      btn.style.opacity = '1';
    }
  }

  // ── User Login Form ──
  var userLoginForm = document.getElementById('user-login-form');
  if (userLoginForm) {
    userLoginForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var phone = document.getElementById('user-login-phone').value.trim();
      var password = document.getElementById('user-login-password').value;
      var btn = document.getElementById('user-login-btn');

      if (!phone || !password) {
        showToast('Please fill out all fields.', 'error');
        return;
      }
      if (phone.length < 10) {
        showToast('Please enter a valid 10-digit mobile number.', 'error');
        return;
      }

      setLoading(btn, true);

      try {
        var response = await fetch(API_BASE + '/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: 'user',
            mobile: phone,
            password: password
          })
        });

        var data = await response.json();

        if (response.ok) {
          // Store auth data in localStorage
          localStorage.setItem('lifeline_token', data.token);
          localStorage.setItem('lifeline_role', data.role);
          localStorage.setItem('lifeline_user', JSON.stringify(data.user));

          showToast(data.message || 'Login successful! Redirecting...', 'success');
          setTimeout(function () {
            window.location.href = './user-dashboard.html';
          }, 1200);
        } else {
          showToast(data.error || 'Login failed. Check your credentials.', 'error');
        }
      } catch (err) {
        showToast('Network error. Make sure the server is running.', 'error');
      } finally {
        setLoading(btn, false);
      }
    });
  }

  // ── Driver Login Form ──
  var driverLoginForm = document.getElementById('driver-login-form');
  if (driverLoginForm) {
    driverLoginForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var phone = document.getElementById('driver-login-phone').value.trim();
      var password = document.getElementById('driver-login-password').value;
      var btn = document.getElementById('driver-login-btn');

      if (!phone || !password) {
        showToast('Please fill out all fields.', 'error');
        return;
      }
      if (phone.length < 10) {
        showToast('Please enter a valid 10-digit mobile number.', 'error');
        return;
      }

      setLoading(btn, true);

      try {
        var response = await fetch(API_BASE + '/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: 'driver',
            mobile: phone,
            password: password
          })
        });

        var data = await response.json();

        if (response.ok) {
          localStorage.setItem('lifeline_token', data.token);
          localStorage.setItem('lifeline_role', data.role);
          localStorage.setItem('lifeline_user', JSON.stringify(data.user));

          showToast(data.message || 'Login successful! Redirecting...', 'success');
          setTimeout(function () {
            window.location.href = './driver-dashboard.html';
          }, 1200);
        } else {
          showToast(data.error || 'Login failed. Check your credentials.', 'error');
        }
      } catch (err) {
        showToast('Network error. Make sure the server is running.', 'error');
      } finally {
        setLoading(btn, false);
      }
    });
  }

})();
