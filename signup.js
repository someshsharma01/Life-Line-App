/* ===================================================
   LIFELINE — Sign-Up Pages JavaScript
   Shared by user-signup.html & driver-signup.html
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

  setupPasswordToggle('toggle-confirm-pw', 'user-confirm-password');
  setupPasswordToggle('toggle-driver-pw', 'driver-password');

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

  // ── Email validation helper ──
  var emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  // ── Set button loading state ──
  function setLoading(btn, loading) {
    if (loading) {
      btn.disabled = true;
      btn.dataset.originalText = btn.textContent;
      btn.textContent = 'Creating Account...';
      btn.style.opacity = '0.7';
    } else {
      btn.disabled = false;
      btn.textContent = btn.dataset.originalText || 'Sign Up';
      btn.style.opacity = '1';
    }
  }

  // ── User Sign-Up Form ──
  var userForm = document.getElementById('user-signup-form');
  if (userForm) {
    userForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var name = document.getElementById('user-fullname').value.trim();
      var mobile = document.getElementById('user-mobile').value.trim();
      var email = document.getElementById('user-email').value.trim();
      var password = document.getElementById('user-password').value;
      var confirmPw = document.getElementById('user-confirm-password').value;
      var btn = document.getElementById('user-signup-btn');

      if (!name || !mobile || !email || !password || !confirmPw) {
        showToast('Please fill out all fields.', 'error');
        return;
      }
      if (!emailPattern.test(email)) {
        showToast('Please enter a valid email address.', 'error');
        return;
      }
      if (password.length < 6) {
        showToast('Password must be at least 6 characters.', 'error');
        return;
      }
      if (password !== confirmPw) {
        showToast('Passwords do not match.', 'error');
        return;
      }

      setLoading(btn, true);

      try {
        var response = await fetch(API_BASE + '/api/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: 'user',
            fullName: name,
            email: email,
            mobile: mobile,
            password: password
          })
        });

        var data = await response.json();

        if (response.ok) {
          showToast(data.message || 'Account created! Redirecting to login...', 'success');
          userForm.reset();
          setTimeout(function () {
            window.location.href = './user-login.html';
          }, 1500);
        } else {
          showToast(data.error || 'Signup failed. Please try again.', 'error');
        }
      } catch (err) {
        showToast('Network error. Make sure the server is running.', 'error');
      } finally {
        setLoading(btn, false);
      }
    });
  }

  // ── Driver Sign-Up Form ──
  var driverForm = document.getElementById('driver-signup-form');
  if (driverForm) {
    driverForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var name = document.getElementById('driver-name').value.trim();
      var mobile = document.getElementById('driver-mobile').value.trim();
      var email = document.getElementById('driver-email').value.trim();
      var ambulance = document.getElementById('driver-ambulance').value.trim();
      var license = document.getElementById('driver-license').value.trim();
      var password = document.getElementById('driver-password').value;
      var btn = document.getElementById('driver-signup-btn');

      if (!name || !mobile || !email || !ambulance || !license || !password) {
        showToast('Please fill out all fields.', 'error');
        return;
      }
      if (!emailPattern.test(email)) {
        showToast('Please enter a valid email address.', 'error');
        return;
      }
      if (password.length < 6) {
        showToast('Password must be at least 6 characters.', 'error');
        return;
      }

      setLoading(btn, true);

      try {
        var response = await fetch(API_BASE + '/api/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: 'driver',
            name: name,
            email: email,
            mobile: mobile,
            ambulanceNumber: ambulance,
            licenseNumber: license,
            password: password
          })
        });

        var data = await response.json();

        if (response.ok) {
          showToast(data.message || 'Account created! Redirecting to login...', 'success');
          driverForm.reset();
          setTimeout(function () {
            window.location.href = './driver-login.html';
          }, 1500);
        } else {
          showToast(data.error || 'Signup failed. Please try again.', 'error');
        }
      } catch (err) {
        showToast('Network error. Make sure the server is running.', 'error');
      } finally {
        setLoading(btn, false);
      }
    });
  }

})();
