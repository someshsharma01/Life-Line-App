/* ===================================================
   LIFELINE — Driver Dashboard JavaScript
   Leaflet.js map + OSRM routing + Time-Based Animation
   
   ANIMATION ENGINE v2:
   ─────────────────────
   • requestAnimationFrame-based interpolation
   • Forced 60-second animation duration for ride acceptance
   • Smoothed bearing with min-distance threshold
   • Socket.io location emits at regular intervals
   =================================================== */

(function () {
  'use strict';

  // ══════════════════════════════════════════════════
  //  AUTH GUARD
  // ══════════════════════════════════════════════════
  var token = localStorage.getItem('lifeline_token');
  var role = localStorage.getItem('lifeline_role');
  var userData = JSON.parse(localStorage.getItem('lifeline_user') || '{}');

  if (!token || role !== 'driver') {
    window.location.href = './driver-login.html';
    return;
  }

  // ══════════════════════════════════════════════════
  //  CONSTANTS
  // ══════════════════════════════════════════════════
  var DELHI_CENTER = [28.6139, 77.2090];
  var DRIVER_START = [28.6350, 77.2250];
  var OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving/';

  // Forced animation duration (ms) for the ride to user
  var RIDE_DURATION_MS = 60000;   // 60 seconds

  // Minimum coordinate distance (degrees, ~33 meters) before
  // updating the bearing. Prevents jitter from dense OSRM coords.
  var MIN_BEARING_DISTANCE = 0.0003;

  // How often (ms) to emit socket location events during animation
  var SOCKET_EMIT_INTERVAL_MS = 3000;

  // ══════════════════════════════════════════════════
  //  STATE
  // ══════════════════════════════════════════════════
  var isOnline = false;
  var activeRequest = null;
  var socket = null;
  var map = null;
  var driverMarker = null;
  var patientMarker = null;
  var routePolyline = null;
  var statusControl = null;

  // Animation state
  var animFrameId = null;
  var animStartTime = null;
  var animDuration = 0;
  var animCoords = [];
  var animSegmentLengths = [];
  var animTotalLength = 0;
  var lastBearing = 0;
  var lastSocketEmit = 0;            // Timestamp of last socket emit

  var driverCurrentPos = DRIVER_START.slice();

  // ══════════════════════════════════════════════════
  //  DOM REFS
  // ══════════════════════════════════════════════════
  var statusDot = document.getElementById('status-dot');
  var statusText = document.getElementById('status-text');
  var notifCount = document.getElementById('notif-count');
  var driverNameDisplay = document.getElementById('driver-name-display');
  var logoutBtn = document.getElementById('logout-btn');

  var requestCard = document.getElementById('request-card');
  var acceptBtn = document.getElementById('accept-btn');
  var rejectBtn = document.getElementById('reject-btn');
  var reqAddress = document.getElementById('req-address');
  var reqPatient = document.getElementById('req-patient');
  var reqDistance = document.getElementById('req-distance');
  var reqEta = document.getElementById('req-eta');

  var mapExpandBtn = document.getElementById('map-expand-btn');
  var mapBody = document.getElementById('map-body');

  var bottomDot = document.getElementById('bottom-dot');
  var bottomStatusText = document.getElementById('bottom-status-text');
  var toggleOnlineBtn = document.getElementById('toggle-online-btn');
  var toggleBtnText = document.getElementById('toggle-btn-text');

  var tripsBody = document.getElementById('trips-body');

  if (userData.name) {
    driverNameDisplay.textContent = userData.name;
  }

  // ══════════════════════════════════════════════════
  //  LEAFLET MAP INITIALIZATION
  // ══════════════════════════════════════════════════

  function initMap() {
    map = L.map('driver-map', {
      center: DRIVER_START,
      zoom: 14,
      zoomControl: false
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19
    }).addTo(map);

    // Driver ambulance marker
    var ambIcon = L.divIcon({
      className: 'dd-ambulance-marker',
      html: '<div class="dd-ambulance-marker__inner" id="dd-ambulance-icon">🚑</div>',
      iconSize: [40, 40],
      iconAnchor: [20, 20]
    });

    driverMarker = L.marker(DRIVER_START, { icon: ambIcon, zIndexOffset: 1000 }).addTo(map);
    driverMarker.bindPopup('<b>Your Ambulance</b>');

    // Online/Offline status control
    var StatusControl = L.Control.extend({
      options: { position: 'bottomleft' },
      onAdd: function () {
        var div = L.DomUtil.create('div', 'dd-map-status-control');
        div.innerHTML = '<span class="dd-map-status-dot" id="map-status-dot"></span>' +
                        '<span id="map-status-text">You are offline</span>';
        return div;
      }
    });
    statusControl = new StatusControl();
    statusControl.addTo(map);

    setTimeout(function () { map.invalidateSize(); }, 200);
  }

  initMap();

  // ══════════════════════════════════════════════════
  //  OSRM ROUTE FETCHING
  // ══════════════════════════════════════════════════

  async function fetchOSRMRoute(startLat, startLng, endLat, endLng) {
    var url = OSRM_BASE +
      startLng + ',' + startLat + ';' +
      endLng + ',' + endLat +
      '?overview=full&geometries=geojson';

    try {
      var res = await fetch(url);
      var data = await res.json();
      if (data.code !== 'Ok' || !data.routes || !data.routes.length) return null;

      var route = data.routes[0];
      var coords = route.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });

      return { coordinates: coords, duration: route.duration, distance: route.distance };
    } catch (err) {
      console.error('OSRM error:', err);
      return null;
    }
  }

  // ══════════════════════════════════════════════════
  //  BEARING CALCULATION (smoothed, with threshold)
  // ══════════════════════════════════════════════════

  /**
   * Standard geographic bearing using atan2.
   * Returns degrees [0, 360) where 0° = North.
   */
  function computeBearing(lat1, lng1, lat2, lng2) {
    var toRad = Math.PI / 180;
    var phi1 = lat1 * toRad;
    var phi2 = lat2 * toRad;
    var dLambda = (lng2 - lng1) * toRad;

    var y = Math.sin(dLambda) * Math.cos(phi2);
    var x = Math.cos(phi1) * Math.sin(phi2) -
            Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  /**
   * Fast approximate distance between two points in degrees.
   * Used only for the bearing threshold check (not for real distance).
   */
  function degreeDistance(lat1, lng1, lat2, lng2) {
    var dLat = lat2 - lat1;
    var dLng = lng2 - lng1;
    return Math.sqrt(dLat * dLat + dLng * dLng);
  }

  /**
   * Get a smoothed bearing between two points.
   *
   * If the points are closer than MIN_BEARING_DISTANCE, the
   * previous bearing is returned (prevents random jitter).
   *
   * Otherwise, the new bearing is blended 70% toward the raw
   * value, smoothing out sharp turns.
   */
  function getSmoothedBearing(lat1, lng1, lat2, lng2) {
    var dist = degreeDistance(lat1, lng1, lat2, lng2);

    // Below threshold → keep previous heading (no jitter)
    if (dist < MIN_BEARING_DISTANCE) {
      return lastBearing;
    }

    var rawBearing = computeBearing(lat1, lng1, lat2, lng2);

    // Handle wrap-around (e.g. 350° → 10° should blend correctly)
    var diff = rawBearing - lastBearing;
    if (diff > 180) diff -= 360;
    if (diff < -180) diff += 360;

    // Blend 70% toward new bearing for smooth transitions
    lastBearing = (lastBearing + diff * 0.7 + 360) % 360;
    return lastBearing;
  }

  /**
   * Apply CSS rotation to the driver's ambulance icon.
   * The 🚑 emoji faces right by default → subtract 90°.
   */
  function rotateDriverIcon(bearing) {
    var el = document.getElementById('dd-ambulance-icon');
    if (el) {
      el.style.transform = 'rotate(' + (bearing - 90) + 'deg)';
    }
  }

  // ══════════════════════════════════════════════════
  //  POLYLINE SEGMENT PRECOMPUTATION & INTERPOLATION
  //
  //  These functions are identical to the user dashboard.
  //  They allow us to find the exact [lat, lng] position
  //  at any fractional distance along the polyline.
  // ══════════════════════════════════════════════════

  /**
   * Precompute cumulative segment lengths.
   * Returns { lengths: [0, d1, d1+d2, ...], total }.
   */
  function precomputeSegmentLengths(coords) {
    var lengths = [0];
    var total = 0;
    for (var i = 1; i < coords.length; i++) {
      total += degreeDistance(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
      lengths.push(total);
    }
    return { lengths: lengths, total: total };
  }

  /**
   * Binary-search interpolation: given a fraction (0 → 1),
   * return the [lat, lng] at that point along the polyline.
   */
  function interpolatePosition(fraction, coords, lengths, total) {
    if (fraction <= 0) return coords[0];
    if (fraction >= 1) return coords[coords.length - 1];

    var targetDist = fraction * total;
    var lo = 0, hi = lengths.length - 1;
    while (lo < hi - 1) {
      var mid = Math.floor((lo + hi) / 2);
      if (lengths[mid] <= targetDist) lo = mid; else hi = mid;
    }

    var segStart = lengths[lo];
    var segEnd = lengths[lo + 1];
    var segFrac = (segEnd > segStart) ? (targetDist - segStart) / (segEnd - segStart) : 0;

    return [
      coords[lo][0] + (coords[lo + 1][0] - coords[lo][0]) * segFrac,
      coords[lo][1] + (coords[lo + 1][1] - coords[lo][1]) * segFrac
    ];
  }

  // ══════════════════════════════════════════════════
  //  TIME-BASED ANIMATION ENGINE (requestAnimationFrame)
  //
  //  Uses elapsed time to interpolate position along the
  //  polyline, giving a smooth realistic speed regardless
  //  of how many OSRM coordinates exist.
  // ══════════════════════════════════════════════════

  /**
   * Start a time-based animation along coords.
   *
   * @param {Array} coords   - [[lat, lng], ...]
   * @param {number} duration - Total animation time (ms)
   * @param {Function} onComplete - Called when finished
   */
  function startTimeAnimation(coords, duration, onComplete) {
    stopAnimation();

    var seg = precomputeSegmentLengths(coords);
    animCoords = coords;
    animSegmentLengths = seg.lengths;
    animTotalLength = seg.total;
    animDuration = duration;
    animStartTime = null;
    lastSocketEmit = 0;

    // Set initial bearing
    if (coords.length >= 2) {
      lastBearing = computeBearing(coords[0][0], coords[0][1], coords[1][0], coords[1][1]);
    }

    // Place marker at start
    driverMarker.setLatLng(coords[0]);
    rotateDriverIcon(lastBearing);

    var prevPos = coords[0];

    /**
     * Core animation frame (~60fps).
     *
     * fraction = clamp(elapsed / duration, 0, 1)
     * position = interpolate along polyline at fraction
     */
    function frame(timestamp) {
      if (!animStartTime) animStartTime = timestamp;

      var elapsed = timestamp - animStartTime;
      var fraction = Math.min(elapsed / animDuration, 1.0);

      // Interpolate position
      var pos = interpolatePosition(fraction, animCoords, animSegmentLengths, animTotalLength);

      // Move marker
      driverMarker.setLatLng(pos);
      driverCurrentPos = [pos[0], pos[1]];

      // Smoothed bearing (with min-distance threshold)
      var bearing = getSmoothedBearing(prevPos[0], prevPos[1], pos[0], pos[1]);
      rotateDriverIcon(bearing);
      prevPos = pos;

      // Emit socket location at regular intervals (every 3 seconds)
      if (timestamp - lastSocketEmit >= SOCKET_EMIT_INTERVAL_MS) {
        lastSocketEmit = timestamp;
        if (socket && activeRequest) {
          var remainMs = Math.max(0, animDuration - elapsed);
          var remainMin = Math.max(1, Math.ceil(remainMs / 60000));

          socket.emit('driver:location', {
            driverId: userData.id,
            tripId: activeRequest.tripId,
            lat: pos[0],
            lng: pos[1],
            eta: remainMin + ' min'
          });
        }
      }

      // Continue or finish
      if (fraction < 1.0) {
        animFrameId = requestAnimationFrame(frame);
      } else {
        animFrameId = null;
        if (onComplete) onComplete();
      }
    }

    animFrameId = requestAnimationFrame(frame);
  }

  function stopAnimation() {
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    animStartTime = null;
  }

  // ══════════════════════════════════════════════════
  //  SOCKET.IO
  // ══════════════════════════════════════════════════

  function initSocket() {
    socket = io(window.location.origin, { auth: { token: token } });

    socket.on('connect', function () {
      console.log('Driver socket connected:', socket.id);
    });

    socket.on('ride:incoming', function (data) {
      showRequest(data);
    });

    socket.on('ride:taken', function (data) {
      if (activeRequest && activeRequest.tripId === data.tripId) {
        hideRequest();
        showToast('This ride was accepted by another driver.', 'info');
      }
    });

    socket.on('disconnect', function () {
      console.log('Driver socket disconnected');
    });
  }

  initSocket();

  // ══════════════════════════════════════════════════
  //  ONLINE / OFFLINE TOGGLE
  // ══════════════════════════════════════════════════

  toggleOnlineBtn.addEventListener('click', function () {
    isOnline ? goOffline() : goOnline();
  });

  function goOnline() {
    isOnline = true;
    statusDot.className = 'dd-header__status-dot dd-header__status-dot--online';
    statusText.textContent = 'Available';
    bottomDot.classList.add('online');
    bottomStatusText.textContent = 'You are online and ready to receive requests';
    toggleBtnText.textContent = 'GO OFFLINE';
    toggleOnlineBtn.classList.add('dd-btn--online');

    var dot = document.getElementById('map-status-dot');
    var txt = document.getElementById('map-status-text');
    if (dot) dot.classList.add('online');
    if (txt) txt.textContent = 'You are online';

    if (socket) {
      socket.emit('driver:online', {
        driverId: userData.id,
        location: { lat: driverCurrentPos[0], lng: driverCurrentPos[1] }
      });
    }
    showToast('You are now ONLINE and receiving requests.', 'success');
  }

  function goOffline() {
    isOnline = false;
    statusDot.className = 'dd-header__status-dot dd-header__status-dot--offline';
    statusText.textContent = 'Offline';
    bottomDot.classList.remove('online');
    bottomStatusText.textContent = 'You are offline';
    toggleBtnText.textContent = 'GO ONLINE';
    toggleOnlineBtn.classList.remove('dd-btn--online');

    var dot = document.getElementById('map-status-dot');
    var txt = document.getElementById('map-status-text');
    if (dot) dot.classList.remove('online');
    if (txt) txt.textContent = 'You are offline';

    if (socket) socket.emit('driver:offline', { driverId: userData.id });
    hideRequest();
    showToast('You are now OFFLINE.', 'info');
  }

  // ══════════════════════════════════════════════════
  //  SHOW / HIDE RIDE REQUEST
  // ══════════════════════════════════════════════════

  async function showRequest(data) {
    activeRequest = data;

    reqAddress.textContent = data.pickupAddress || '123 Main Street, City Center';
    var p = data.patientInfo || {};
    reqPatient.textContent = 'Patient: ' +
      (p.gender || 'Unknown') + ' · Age: ' + (p.age || '--') +
      ' · Emergency: ' + (p.emergency || 'N/A');

    var pickupLat = (data.pickupLocation && data.pickupLocation.lat) || DELHI_CENTER[0];
    var pickupLng = (data.pickupLocation && data.pickupLocation.lng) || DELHI_CENTER[1];

    // Place patient marker
    if (patientMarker) map.removeLayer(patientMarker);
    var patIcon = L.divIcon({
      className: 'dd-patient-marker',
      html: '<div class="dd-patient-marker__inner"><span class="dd-patient-marker__label">SOS</span></div>',
      iconSize: [32, 32],
      iconAnchor: [16, 32]
    });
    patientMarker = L.marker([pickupLat, pickupLng], { icon: patIcon, zIndexOffset: 900 }).addTo(map);
    patientMarker.bindPopup('<b>Patient Pickup</b><br>' + (data.pickupAddress || 'Unknown'));

    // Fetch OSRM route for distance/ETA display
    var routeData = await fetchOSRMRoute(driverCurrentPos[0], driverCurrentPos[1], pickupLat, pickupLng);

    if (routeData) {
      var distKm = (routeData.distance / 1000).toFixed(1);
      var etaMin = Math.ceil(routeData.duration / 60);
      reqDistance.querySelector('strong').textContent = distKm + ' km';
      reqEta.querySelector('strong').textContent = etaMin + ' min';

      // Draw dashed preview route
      if (routePolyline) map.removeLayer(routePolyline);
      routePolyline = L.polyline(routeData.coordinates, {
        color: '#2e6cad', weight: 4, opacity: 0.5, dashArray: '10, 6', lineCap: 'round'
      }).addTo(map);

      // Fit to show both markers
      map.fitBounds(L.latLngBounds([driverCurrentPos, [pickupLat, pickupLng]]), { padding: [60, 60] });

      // Cache route data for accept
      activeRequest._routeData = routeData;
    } else {
      reqDistance.querySelector('strong').textContent = '-- km';
      reqEta.querySelector('strong').textContent = '-- min';
    }

    requestCard.style.display = 'block';
    notifCount.style.display = 'flex';
    notifCount.textContent = '1';
    requestCard.style.animation = 'none';
    requestCard.offsetHeight;
    requestCard.style.animation = 'slideDown 0.4s ease';
  }

  function hideRequest() {
    requestCard.style.display = 'none';
    notifCount.style.display = 'none';
    if (patientMarker) { map.removeLayer(patientMarker); patientMarker = null; }
    if (routePolyline) { map.removeLayer(routePolyline); routePolyline = null; }
    activeRequest = null;
  }

  // ══════════════════════════════════════════════════
  //  ACCEPT / REJECT RIDE
  // ══════════════════════════════════════════════════

  acceptBtn.addEventListener('click', function () {
    if (!activeRequest) return;

    // Emit acceptance
    if (socket) {
      socket.emit('ride:accept', {
        driverId: userData.id,
        tripId: activeRequest.tripId,
        userId: activeRequest.userId,
        driverLocation: { lat: driverCurrentPos[0], lng: driverCurrentPos[1] },
        distance: reqDistance.querySelector('strong').textContent,
        eta: reqEta.querySelector('strong').textContent
      });
    }

    addTripRow(
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      activeRequest.pickupAddress || 'Unknown',
      'accepted'
    );

    showToast('Ride accepted! Navigating to patient...', 'success');

    // Upgrade route to solid
    if (routePolyline) {
      routePolyline.setStyle({ opacity: 0.85, dashArray: null, weight: 5 });
    }

    // Start time-based animation (forced 60 seconds)
    if (activeRequest._routeData) {
      startTimeAnimation(activeRequest._routeData.coordinates, RIDE_DURATION_MS, function () {
        showToast('Arrived at patient location!', 'success');
        if (socket && activeRequest) {
          socket.emit('trip:complete', { tripId: activeRequest.tripId });
        }
      });
    }

    // Hide request card but keep map elements
    requestCard.style.display = 'none';
    notifCount.style.display = 'none';
  });

  rejectBtn.addEventListener('click', function () {
    hideRequest();
    showToast('Request rejected.', 'info');
  });

  // ══════════════════════════════════════════════════
  //  MAP EXPAND
  // ══════════════════════════════════════════════════

  mapExpandBtn.addEventListener('click', function () {
    mapBody.classList.toggle('expanded');
    setTimeout(function () { map.invalidateSize(); }, 400);
  });

  // ══════════════════════════════════════════════════
  //  TRIP TABLE
  // ══════════════════════════════════════════════════

  function addTripRow(time, address, status) {
    var tr = document.createElement('tr');
    var badgeClass = 'dd-badge--' + status;
    var badgeText = status.charAt(0).toUpperCase() + status.slice(1);
    var icon = status === 'completed' ? '✓' : status === 'cancelled' ? '✕' : '●';
    tr.innerHTML = '<td>' + time + '</td><td>' + address + '</td>' +
      '<td><span class="dd-badge ' + badgeClass + '">' + icon + ' ' + badgeText + '</span></td>';
    tripsBody.insertBefore(tr, tripsBody.firstChild);
  }

  // ══════════════════════════════════════════════════
  //  LOGOUT
  // ══════════════════════════════════════════════════

  logoutBtn.addEventListener('click', function () {
    if (socket) {
      socket.emit('driver:offline', { driverId: userData.id });
      socket.disconnect();
    }
    localStorage.removeItem('lifeline_token');
    localStorage.removeItem('lifeline_role');
    localStorage.removeItem('lifeline_user');
    window.location.href = './index.html';
  });

  // ══════════════════════════════════════════════════
  //  TOAST
  // ══════════════════════════════════════════════════

  function showToast(message, type) {
    var t = document.querySelector('.dd-toast');
    if (t) t.remove();
    var toast = document.createElement('div');
    toast.className = 'dd-toast';
    toast.textContent = message;
    var colors = { success: '#27ae60', error: '#c0392b', info: '#2e6cad' };
    toast.style.cssText =
      'position:fixed;bottom:90px;left:50%;transform:translateX(-50%);' +
      'padding:14px 28px;border-radius:10px;font-family:var(--font-family);' +
      'font-size:0.9rem;font-weight:500;color:#fff;z-index:9999;' +
      'opacity:0;transition:opacity 0.3s ease;max-width:90%;text-align:center;' +
      'box-shadow:0 6px 24px rgba(0,0,0,0.2);background:' + (colors[type] || colors.info) + ';';
    document.body.appendChild(toast);
    requestAnimationFrame(function () { toast.style.opacity = '1'; });
    setTimeout(function () {
      toast.style.opacity = '0';
      setTimeout(function () { if (toast.parentNode) toast.remove(); }, 300);
    }, 3500);
  }

  // ══════════════════════════════════════════════════
  //  LOAD TRIP HISTORY
  // ══════════════════════════════════════════════════

  async function loadTripHistory() {
    try {
      var response = await fetch('/api/trip/history', {
        headers: { 'Authorization': 'Bearer ' + token }
      });
      if (!response.ok) return;
      var trips = await response.json();
      trips.forEach(function (trip) {
        var time = new Date(trip.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        var addr = trip.pickupAddress || 'Unknown';
        if (trip.hospitalDestination) addr += ' → ' + trip.hospitalDestination;
        addTripRow(time, addr, trip.status);
      });
    } catch (err) { /* silent */ }
  }

  loadTripHistory();

})();
