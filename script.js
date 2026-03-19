/* ===================================================
   LIFELINE — Landing Page JavaScript
   Pure Vanilla JS — No libraries
   =================================================== */

(function () {
  'use strict';

  // ── DOM Elements ──
  const header = document.getElementById('header');
  const hamburger = document.getElementById('hamburger');
  const nav = document.getElementById('nav');
  const contactForm = document.getElementById('contact-form');

  // ── Mobile Menu Overlay ──
  const overlay = document.createElement('div');
  overlay.classList.add('overlay');
  document.body.appendChild(overlay);

  // ── Header scroll effect ──
  function handleScroll() {
    if (window.scrollY > 50) {
      header.classList.add('header--scrolled');
    } else {
      header.classList.remove('header--scrolled');
    }
  }

  window.addEventListener('scroll', handleScroll, { passive: true });
  handleScroll(); // run on load

  // ── Mobile nav toggle ──
  function toggleNav() {
    const isOpen = nav.classList.contains('open');
    nav.classList.toggle('open');
    hamburger.classList.toggle('active');
    overlay.classList.toggle('active');
    hamburger.setAttribute('aria-expanded', !isOpen);
    document.body.style.overflow = isOpen ? '' : 'hidden';
  }

  function closeNav() {
    nav.classList.remove('open');
    hamburger.classList.remove('active');
    overlay.classList.remove('active');
    hamburger.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  }

  hamburger.addEventListener('click', toggleNav);
  overlay.addEventListener('click', closeNav);

  // Close nav when clicking a nav link
  const navLinks = document.querySelectorAll('.header__nav-link');
  navLinks.forEach(function (link) {
    link.addEventListener('click', closeNav);
  });

  // ── Smooth scroll for anchor links (fallback) ──
  navLinks.forEach(function (link) {
    link.addEventListener('click', function (e) {
      const targetId = this.getAttribute('href');
      if (targetId && targetId.startsWith('#')) {
        e.preventDefault();
        const targetEl = document.querySelector(targetId);
        if (targetEl) {
          const offsetTop = targetEl.getBoundingClientRect().top + window.pageYOffset - 70;
          window.scrollTo({ top: offsetTop, behavior: 'smooth' });
        }
      }
    });
  });

  // ── Contact form handling ──
  if (contactForm) {
    contactForm.addEventListener('submit', function (e) {
      e.preventDefault();

      const name = document.getElementById('contact-name').value.trim();
      const email = document.getElementById('contact-email').value.trim();
      const message = document.getElementById('contact-message').value.trim();

      // Basic validation
      if (!name || !email || !message) {
        showToast('Please fill out all fields.', 'error');
        return;
      }

      // Simple email regex
      var emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(email)) {
        showToast('Please enter a valid email address.', 'error');
        return;
      }

      // Simulate successful submission
      showToast('Your message has been sent! We will get back to you soon.', 'success');
      contactForm.reset();
    });
  }

  // ── Toast notification ──
  function showToast(message, type) {
    // Remove existing toast
    var existingToast = document.querySelector('.toast');
    if (existingToast) {
      existingToast.remove();
    }

    var toast = document.createElement('div');
    toast.className = 'toast toast--' + type;
    toast.textContent = message;

    // Styles
    toast.style.cssText =
      'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);' +
      'padding:14px 28px;border-radius:8px;font-family:var(--font-family);' +
      'font-size:0.92rem;font-weight:500;color:#fff;z-index:9999;' +
      'opacity:0;transition:opacity 0.3s ease;max-width:90%;text-align:center;' +
      'box-shadow:0 4px 20px rgba(0,0,0,0.2);';

    toast.style.background = type === 'success' ? '#27ae60' : '#c0392b';

    document.body.appendChild(toast);

    // Animate in
    requestAnimationFrame(function () {
      toast.style.opacity = '1';
    });

    // Auto-dismiss
    setTimeout(function () {
      toast.style.opacity = '0';
      setTimeout(function () {
        if (toast.parentNode) toast.remove();
      }, 300);
    }, 3500);
  }

  // ── Scroll-triggered animations ──
  function animateOnScroll() {
    var elements = document.querySelectorAll('.card, .about__text, .contact__form');
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.style.opacity = '1';
            entry.target.style.transform = 'translateY(0)';
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15 }
    );

    elements.forEach(function (el) {
      el.style.opacity = '0';
      el.style.transform = 'translateY(24px)';
      el.style.transition = 'opacity 0.6s ease, transform 0.6s ease';
      observer.observe(el);
    });
  }

  animateOnScroll();
})();
