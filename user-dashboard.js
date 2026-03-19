/* ===================================================
   LIFELINE — User Dashboard JavaScript
   Leaflet.js map + OSRM routing + Time-Based Animation
   
   ANIMATION ENGINE v2:
   ─────────────────────
   • requestAnimationFrame-based interpolation (not array loops)
   • Phase 1 (driver → user): forced to ~60 seconds
   • Phase 2 (user → hospital): forced to ~90 seconds
   • Smoothed bearing with min-distance threshold (no jitter)
   • Two-phase trip state machine with seamless hand-off
   =================================================== */

(function () {
  'use strict';

  // ══════════════════════════════════════════════════
  //  AUTH GUARD
  // ══════════════════════════════════════════════════
  var token = localStorage.getItem('lifeline_token');
  var role = localStorage.getItem('lifeline_role');
  var userData = JSON.parse(localStorage.getItem('lifeline_user') || '{}');

  if (!token || role !== 'user') {
    window.location.href = './user-login.html';
    return;
  }

  // ══════════════════════════════════════════════════
  //  CONSTANTS
  // ══════════════════════════════════════════════════
  var DELHI_CENTER = [28.6139, 77.2090];
  var OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving/';

  // Forced animation durations (milliseconds)
  var PHASE1_DURATION_MS = 60000;   // 60 seconds: driver → user
  var PHASE2_DURATION_MS = 90000;   // 90 seconds: user → hospital

  // Minimum distance (in degrees, ~0.0001 ≈ 11 meters) between two points
  // before we update the bearing. This prevents jitter when OSRM returns
  // coordinates that are extremely close together.
  var MIN_BEARING_DISTANCE = 0.0003;

  // ══════════════════════════════════════════════════
  //  TRIP STATE MACHINE
  //
  //  States:
  //    'idle'              → no active trip
  //    'waiting'           → request sent, waiting for driver
  //    'phase1_animating'  → ambulance moving toward user
  //    'phase1_arrived'    → ambulance at user, waiting for hospital selection
  //    'phase2_animating'  → ambulance moving toward hospital
  //    'completed'         → trip finished
  // ══════════════════════════════════════════════════
  var tripState = 'idle';

  // ══════════════════════════════════════════════════
  //  STATE
  // ══════════════════════════════════════════════════
  var socket = null;
  var activeTripId = null;
  var map = null;
  var userMarker = null;
  var ambulanceMarker = null;
  var routePolyline = null;
  var hospitalMarkers = [];

  // Animation state
  var animFrameId = null;           // requestAnimationFrame handle
  var animStartTime = null;         // timestamp when animation began
  var animDuration = 0;             // target duration in ms
  var animCoords = [];              // [lat, lng] array from OSRM
  var animSegmentLengths = [];      // cumulative distance array for interpolation
  var animTotalLength = 0;          // total polyline length (degrees)
  var lastBearing = 0;              // smoothed bearing (degrees)

  // ══════════════════════════════════════════════════
  //  DOM REFS
  // ══════════════════════════════════════════════════
  var requestBtn = document.getElementById('request-btn');
  var statusOverlay = document.getElementById('status-overlay');
  var overlayTitle = document.getElementById('overlay-title');
  var overlaySubtitle = document.getElementById('overlay-subtitle');
  var overlayEta = document.getElementById('overlay-eta');
  var etaDisplay = document.getElementById('eta-display');

  var requestModal = document.getElementById('request-modal');
  var requestModalClose = document.getElementById('request-modal-close');
  var submitRequestBtn = document.getElementById('submit-request-btn');

  var hospitalModal = document.getElementById('hospital-modal');
  var hospitalModalClose = document.getElementById('hospital-modal-close');
  var hospitalBtn = document.getElementById('hospital-btn');
  var hospitalList = document.getElementById('hospital-list');

  var contactsModal = document.getElementById('contacts-modal');
  var contactsModalClose = document.getElementById('contacts-modal-close');
  var contactsBtn = document.getElementById('contacts-btn');
  var contactsList = document.getElementById('contacts-list');
  var addContactBtn = document.getElementById('add-contact-btn');

  var profileBtn = document.getElementById('profile-btn');

  // ══════════════════════════════════════════════════
  //  HOSPITAL DATA (real Delhi coordinates)
  // ══════════════════════════════════════════════════
  var hospitals = [
    { name: 'All India Institute of Medical Sciences', address: 'Sri Aurobindo Marg, Ansari Nagar', lat: 28.5672, lng: 77.2100, distance: '5.2 km', eta: '14 min' },
    { name: 'Safdarjung Hospital', address: 'Ring Road, New Delhi', lat: 28.5685, lng: 77.2066, distance: '5.0 km', eta: '13 min' },
    { name: 'Max Super Speciality Hospital', address: 'Saket, New Delhi', lat: 28.5270, lng: 77.2149, distance: '9.7 km', eta: '24 min' },
    { name: 'Fortis Hospital', address: 'Vasant Kunj, New Delhi', lat: 28.5198, lng: 77.1567, distance: '12.1 km', eta: '30 min' },
    { name: 'Apollo Hospital', address: 'Mathura Road, Jasola', lat: 28.5355, lng: 77.2810, distance: '11.3 km', eta: '28 min' },
    { name: 'Sir Ganga Ram Hospital', address: 'Rajinder Nagar, New Delhi', lat: 28.6394, lng: 77.1860, distance: '2.5 km', eta: '8 min' }
  ];

  // ══════════════════════════════════════════════════
  //  LEAFLET MAP INITIALIZATION
  // ══════════════════════════════════════════════════

  function initMap() {
    map = L.map('user-map', {
      center: DELHI_CENTER,
      zoom: 14,
      zoomControl: false
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    }).addTo(map);

    // User location marker (pulsing dot)
    var userIcon = L.divIcon({
      className: 'user-location-marker',
      html: '<div class="user-location-marker__pulse"></div>' +
            '<div class="user-location-marker__dot"></div>',
      iconSize: [20, 20],
      iconAnchor: [10, 10]
    });

    userMarker = L.marker(DELHI_CENTER, { icon: userIcon, zIndexOffset: 1000 }).addTo(map);
    userMarker.bindPopup('<b>Your Location</b><br>Delhi, India');

    // Hospital markers
    hospitals.forEach(function (h) {
      var hIcon = L.divIcon({
        className: 'hospital-map-marker',
        html: '<div class="hospital-map-marker__icon">H</div>',
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });
      var marker = L.marker([h.lat, h.lng], { icon: hIcon }).addTo(map);
      marker.bindPopup('<b>' + h.name + '</b><br>' + h.address + '<br><i>' + h.distance + ' away</i>');
      hospitalMarkers.push(marker);
    });
  }

  initMap();

  // ══════════════════════════════════════════════════
  //  OSRM ROUTE FETCHING
  // ══════════════════════════════════════════════════

  /**
   * Fetch actual road route from the public OSRM API.
   *
   * @param {number} startLat
   * @param {number} startLng
   * @param {number} endLat
   * @param {number} endLng
   * @returns {Promise<{coordinates: Array, duration: number, distance: number}|null>}
   */
  async function fetchOSRMRoute(startLat, startLng, endLat, endLng) {
    var url = OSRM_BASE +
      startLng + ',' + startLat + ';' +
      endLng + ',' + endLat +
      '?overview=full&geometries=geojson';

    try {
      var res = await fetch(url);
      var data = await res.json();

      if (data.code !== 'Ok' || !data.routes || !data.routes.length) {
        console.warn('OSRM: No route found');
        return null;
      }

      var route = data.routes[0];
      // GeoJSON [lng, lat] → Leaflet [lat, lng]
      var coords = route.geometry.coordinates.map(function (c) {
        return [c[1], c[0]];
      });

      return {
        coordinates: coords,
        duration: route.duration,
        distance: route.distance
      };
    } catch (err) {
      console.error('OSRM fetch error:', err);
      return null;
    }
  }

  // ══════════════════════════════════════════════════
  //  BEARING CALCULATION (smoothed, with threshold)
  // ══════════════════════════════════════════════════

  /**
   * Calculate the geographic bearing (heading) between two points.
   *
   * Uses the standard forward-azimuth formula:
   *   θ = atan2( sin(Δλ)·cos(φ₂),
   *              cos(φ₁)·sin(φ₂) − sin(φ₁)·cos(φ₂)·cos(Δλ) )
   *
   * Returns degrees in [0, 360) where 0° = North, 90° = East.
   *
   * @param {number} lat1 - From latitude (degrees)
   * @param {number} lng1 - From longitude (degrees)
   * @param {number} lat2 - To latitude (degrees)
   * @param {number} lng2 - To longitude (degrees)
   * @returns {number} Bearing in degrees [0, 360)
   */
  function computeBearing(lat1, lng1, lat2, lng2) {
    var toRad = Math.PI / 180;
    var phi1 = lat1 * toRad;
    var phi2 = lat2 * toRad;
    var dLambda = (lng2 - lng1) * toRad;

    var y = Math.sin(dLambda) * Math.cos(phi2);
    var x = Math.cos(phi1) * Math.sin(phi2) -
            Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

    var theta = Math.atan2(y, x);
    // Convert from radians to degrees, normalize to [0, 360)
    return (theta * 180 / Math.PI + 360) % 360;
  }

  /**
   * Calculate the Euclidean distance between two lat/lng points
   * in degrees. This is a fast approximate check (NOT for real
   * distance), used only to decide if the points are far enough
   * apart to warrant a bearing update.
   *
   * @param {number} lat1
   * @param {number} lng1
   * @param {number} lat2
   * @param {number} lng2
   * @returns {number} Distance in degrees (approx)
   */
  function degreeDistance(lat1, lng1, lat2, lng2) {
    var dLat = lat2 - lat1;
    var dLng = lng2 - lng1;
    return Math.sqrt(dLat * dLat + dLng * dLng);
  }

  /**
   * Get a smoothed bearing between two points. Returns the
   * previous bearing if the points are too close together
   * (below MIN_BEARING_DISTANCE), which prevents the icon
   * from jittering when OSRM returns densely packed coords.
   *
   * @param {number} lat1
   * @param {number} lng1
   * @param {number} lat2
   * @param {number} lng2
   * @returns {number} Smoothed bearing in degrees
   */
  function getSmoothedBearing(lat1, lng1, lat2, lng2) {
    var dist = degreeDistance(lat1, lng1, lat2, lng2);

    // If the two points are too close, keep the previous heading
    // to avoid random jittering from tiny coordinate differences
    if (dist < MIN_BEARING_DISTANCE) {
      return lastBearing;
    }

    var rawBearing = computeBearing(lat1, lng1, lat2, lng2);

    // Smooth the transition: interpolate 70% toward new bearing
    // to prevent sudden jumps on sharp turns
    var diff = rawBearing - lastBearing;

    // Handle wrap-around (e.g. 350° → 10° should go +20, not -340)
    if (diff > 180) diff -= 360;
    if (diff < -180) diff += 360;

    lastBearing = (lastBearing + diff * 0.7 + 360) % 360;
    return lastBearing;
  }

  // ══════════════════════════════════════════════════
  //  AMBULANCE MARKER
  // ══════════════════════════════════════════════════

  /**
   * Create or reposition the ambulance Leaflet marker.
   */
  function createAmbulanceMarker(latlng) {
    var icon = L.divIcon({
      className: 'ambulance-marker',
      html: '<div class="ambulance-marker__inner" id="ambulance-icon-inner">🚑</div>',
      iconSize: [40, 40],
      iconAnchor: [20, 20]
    });

    if (ambulanceMarker) {
      ambulanceMarker.setLatLng(latlng);
      ambulanceMarker.setIcon(icon);
    } else {
      ambulanceMarker = L.marker(latlng, { icon: icon, zIndexOffset: 2000 }).addTo(map);
    }
  }

  /**
   * Apply CSS rotation to the ambulance emoji.
   * The 🚑 emoji points RIGHT by default, so we subtract 90°
   * to align it with compass bearings (0° = North).
   *
   * @param {number} bearing - Compass bearing in degrees
   */
  function rotateAmbulance(bearing) {
    var el = document.getElementById('ambulance-icon-inner');
    if (el) {
      el.style.transform = 'rotate(' + (bearing - 90) + 'deg)';
    }
  }

  // ══════════════════════════════════════════════════
  //  POLYLINE SEGMENT LENGTH PRECOMPUTATION
  //
  //  To interpolate a position along the polyline by
  //  elapsed time, we precompute cumulative segment
  //  lengths. This lets us binary-search for the exact
  //  position at any fractional distance along the route.
  // ══════════════════════════════════════════════════

  /**
   * Precompute cumulative Euclidean segment lengths for
   * a coordinate array. Returns { lengths: [0, d1, d1+d2, ...], total }.
   *
   * @param {Array} coords - [[lat, lng], ...]
   * @returns {{ lengths: number[], total: number }}
   */
  function precomputeSegmentLengths(coords) {
    var lengths = [0];
    var total = 0;

    for (var i = 1; i < coords.length; i++) {
      var d = degreeDistance(coords[i - 1][0], coords[i - 1][1],
                            coords[i][0], coords[i][1]);
      total += d;
      lengths.push(total);
    }

    return { lengths: lengths, total: total };
  }

  /**
   * Given a fractional distance along the polyline (0.0 to 1.0),
   * return the interpolated [lat, lng] position.
   *
   * Uses binary search on the cumulative lengths array for O(log n)
   * performance, then linearly interpolates within the found segment.
   *
   * @param {number} fraction - 0.0 (start) to 1.0 (end)
   * @param {Array} coords    - [[lat, lng], ...]
   * @param {number[]} lengths - cumulative segment lengths
   * @param {number} total    - total polyline length
   * @returns {number[]} [lat, lng]
   */
  function interpolatePosition(fraction, coords, lengths, total) {
    if (fraction <= 0) return coords[0];
    if (fraction >= 1) return coords[coords.length - 1];

    var targetDist = fraction * total;

    // Binary search for the segment containing targetDist
    var lo = 0, hi = lengths.length - 1;
    while (lo < hi - 1) {
      var mid = Math.floor((lo + hi) / 2);
      if (lengths[mid] <= targetDist) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    // lo is the index of the segment start
    var segStart = lengths[lo];
    var segEnd = lengths[lo + 1];
    var segFraction = (segEnd > segStart)
      ? (targetDist - segStart) / (segEnd - segStart)
      : 0;

    // Linear interpolation within the segment
    var lat = coords[lo][0] + (coords[lo + 1][0] - coords[lo][0]) * segFraction;
    var lng = coords[lo][1] + (coords[lo + 1][1] - coords[lo][1]) * segFraction;

    return [lat, lng];
  }

  // ══════════════════════════════════════════════════
  //  TIME-BASED ANIMATION ENGINE (requestAnimationFrame)
  //
  //  Instead of stepping through array indices at a fixed
  //  interval, we use elapsed-time-based interpolation.
  //
  //  The marker position at any frame is:
  //    fraction = clamp(elapsed / totalDuration, 0, 1)
  //    position = interpolatePosition(fraction)
  //
  //  This guarantees:
  //    • Phase 1 takes exactly PHASE1_DURATION_MS
  //    • Phase 2 takes exactly PHASE2_DURATION_MS
  //    • Smooth movement regardless of coord density
  // ══════════════════════════════════════════════════

  /**
   * Start the time-based animation loop.
   *
   * @param {Array} coords   - [[lat, lng], ...] from OSRM
   * @param {number} duration - Animation duration in ms
   * @param {Function} onComplete - Called when animation finishes
   */
  function startTimeAnimation(coords, duration, onComplete) {
    // Stop any previous animation
    stopAnimation();

    // Precompute segment lengths for fast interpolation
    var seg = precomputeSegmentLengths(coords);
    animCoords = coords;
    animSegmentLengths = seg.lengths;
    animTotalLength = seg.total;
    animDuration = duration;
    animStartTime = null;

    // Reset bearing to initial heading
    if (coords.length >= 2) {
      lastBearing = computeBearing(
        coords[0][0], coords[0][1],
        coords[1][0], coords[1][1]
      );
    }

    // Place ambulance at start
    createAmbulanceMarker(coords[0]);
    rotateAmbulance(lastBearing);

    // Previous position for bearing calculation
    var prevPos = coords[0];

    /**
     * Core animation frame. Called ~60fps by the browser.
     *
     * @param {DOMHighResTimeStamp} timestamp
     */
    function frame(timestamp) {
      // Record the start time on the very first frame
      if (!animStartTime) animStartTime = timestamp;

      // Calculate how far through the animation we are (0 → 1)
      var elapsed = timestamp - animStartTime;
      var fraction = Math.min(elapsed / animDuration, 1.0);

      // Interpolate the marker's position along the polyline
      var pos = interpolatePosition(fraction, animCoords, animSegmentLengths, animTotalLength);

      // Move the Leaflet marker
      ambulanceMarker.setLatLng(pos);

      // Calculate smoothed bearing (with min-distance threshold)
      var bearing = getSmoothedBearing(prevPos[0], prevPos[1], pos[0], pos[1]);
      rotateAmbulance(bearing);
      prevPos = pos;

      // Update ETA display based on remaining time
      var remainMs = Math.max(0, animDuration - elapsed);
      var remainMin = Math.ceil(remainMs / 60000);

      if (fraction >= 0.95) {
        overlayEta.textContent = 'Arriving';
        etaDisplay.textContent = 'Arriving';
      } else {
        overlayEta.textContent = 'ETA: ' + remainMin + ' min';
        etaDisplay.textContent = 'ETA: ' + remainMin + ' min';
      }

      // Continue or finish
      if (fraction < 1.0) {
        animFrameId = requestAnimationFrame(frame);
      } else {
        // Animation complete
        animFrameId = null;
        if (onComplete) onComplete();
      }
    }

    // Kick off the loop
    animFrameId = requestAnimationFrame(frame);
  }

  /**
   * Stop any running animation.
   */
  function stopAnimation() {
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    animStartTime = null;
  }

  // ══════════════════════════════════════════════════
  //  ROUTE DRAWING
  // ══════════════════════════════════════════════════

  /**
   * Draw a polyline on the map and fit bounds.
   *
   * @param {Array} coords - [[lat, lng], ...]
   */
  function drawRoute(coords) {
    if (routePolyline) {
      map.removeLayer(routePolyline);
    }

    routePolyline = L.polyline(coords, {
      color: '#2e6cad',
      weight: 5,
      opacity: 0.8,
      dashArray: '12, 8',
      lineCap: 'round'
    }).addTo(map);

    var bounds = L.latLngBounds(coords);
    map.fitBounds(bounds, { padding: [80, 80] });
  }

  // ══════════════════════════════════════════════════
  //  SOCKET.IO
  // ══════════════════════════════════════════════════

  function initSocket() {
    socket = io(window.location.origin, { auth: { token: token } });

    socket.on('connect', function () {
      console.log('User socket connected:', socket.id);
    });

    socket.on('ride:accepted', function (data) {
      onRideAccepted(data);
    });

    socket.on('driver:location:update', function (data) {
      onDriverLocation(data);
    });

    socket.on('trip:completed', function (data) {
      onTripCompleted(data);
    });

    socket.on('disconnect', function () {
      console.log('User socket disconnected');
    });
  }

  initSocket();

  // ══════════════════════════════════════════════════
  //  REQUEST FLOW
  // ══════════════════════════════════════════════════

  requestBtn.addEventListener('click', function () {
    requestModal.style.display = 'flex';
  });

  requestModalClose.addEventListener('click', function () {
    requestModal.style.display = 'none';
  });

  requestModal.addEventListener('click', function (e) {
    if (e.target === requestModal) requestModal.style.display = 'none';
  });

  submitRequestBtn.addEventListener('click', async function () {
    var addr = document.getElementById('pickup-address').value.trim();
    var gender = document.getElementById('patient-gender').value;
    var age = parseInt(document.getElementById('patient-age').value, 10) || 0;
    var emergency = document.getElementById('patient-emergency').value.trim();

    if (!addr) {
      showToast('Please enter a pickup address.', 'error');
      return;
    }

    submitRequestBtn.disabled = true;
    submitRequestBtn.textContent = 'Searching for drivers...';

    try {
      var response = await fetch('/api/trip/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({
          pickupAddress: addr,
          pickupLocation: { lat: DELHI_CENTER[0], lng: DELHI_CENTER[1] },
          patientInfo: { gender: gender, age: age, emergency: emergency }
        })
      });

      var result = await response.json();

      if (response.ok) {
        activeTripId = result.trip._id;
        tripState = 'waiting';

        socket.emit('ride:request', {
          userId: userData.id,
          tripId: activeTripId,
          pickupAddress: addr,
          pickupLocation: { lat: DELHI_CENTER[0], lng: DELHI_CENTER[1] },
          patientInfo: { gender: gender, age: age, emergency: emergency }
        });

        requestModal.style.display = 'none';
        showToast('Request sent! Searching for nearby drivers...', 'success');
        etaDisplay.textContent = 'Searching...';
      } else {
        showToast(result.error || 'Failed to create request.', 'error');
      }
    } catch (err) {
      showToast('Network error. Is the server running?', 'error');
    } finally {
      submitRequestBtn.disabled = false;
      submitRequestBtn.textContent = '🚑 Send Request';
    }
  });

  // ══════════════════════════════════════════════════
  //  PHASE 1: RIDE ACCEPTED → ANIMATE TO USER
  // ══════════════════════════════════════════════════

  async function onRideAccepted(data) {
    showToast('Ambulance found! Driver is on the way.', 'success');

    // Show status overlay
    overlayTitle.textContent = 'Ambulance on the way!';
    overlaySubtitle.textContent = 'Driver: ' + (data.driverName || '--') +
      ' | Ambulance: ' + (data.ambulanceNumber || '--');
    overlayEta.textContent = 'ETA: calculating...';
    statusOverlay.style.display = 'block';
    etaDisplay.textContent = 'ETA: calculating...';

    // Driver's starting coordinates
    var driverLat = (data.driverLocation && data.driverLocation.lat) || 28.6350;
    var driverLng = (data.driverLocation && data.driverLocation.lng) || 77.2250;

    // Fetch actual road route from OSRM
    var routeData = await fetchOSRMRoute(driverLat, driverLng, DELHI_CENTER[0], DELHI_CENTER[1]);

    if (routeData && routeData.coordinates.length >= 2) {
      var etaMin = Math.ceil(routeData.duration / 60);
      var distKm = (routeData.distance / 1000).toFixed(1);
      overlayEta.textContent = 'ETA: ' + etaMin + ' min (' + distKm + ' km)';
      etaDisplay.textContent = 'ETA: ' + etaMin + ' min';

      // Draw the route polyline
      drawRoute(routeData.coordinates);

      // ── Begin Phase 1 animation (forced 60 seconds) ──
      tripState = 'phase1_animating';

      startTimeAnimation(routeData.coordinates, PHASE1_DURATION_MS, function () {
        // Phase 1 complete — ambulance has reached the user
        onPhase1Complete();
      });

    } else {
      // Fallback: straight line
      showToast('Could not fetch road route. Using estimate.', 'info');
      overlayEta.textContent = 'ETA: ' + (data.eta || '5 min');
      etaDisplay.textContent = 'ETA: ' + (data.eta || '5 min');

      var fallback = [[driverLat, driverLng], DELHI_CENTER];
      drawRoute(fallback);

      tripState = 'phase1_animating';
      startTimeAnimation(fallback, PHASE1_DURATION_MS, function () {
        onPhase1Complete();
      });
    }
  }

  /**
   * Called when Phase 1 animation finishes.
   * The ambulance stays on the map at the user's location.
   * The user must now select a hospital for Phase 2.
   */
  function onPhase1Complete() {
    tripState = 'phase1_arrived';

    showToast('Ambulance has arrived! Select a hospital to continue.', 'success');
    overlayTitle.textContent = 'Ambulance Arrived!';
    overlayEta.textContent = 'Select a hospital';
    etaDisplay.textContent = 'Select hospital';

    // Remove the route polyline (Phase 1 is done)
    if (routePolyline) {
      map.removeLayer(routePolyline);
      routePolyline = null;
    }

    // Re-center map on user
    map.setView(DELHI_CENTER, 14, { animate: true });

    // Do NOT remove the ambulance marker — it stays visible
    // The user clicks "Nearby Hospital" → selects one → triggers Phase 2
  }

  // ══════════════════════════════════════════════════
  //  PHASE 2: ANIMATE TO HOSPITAL
  // ══════════════════════════════════════════════════

  /**
   * Begin Phase 2: Fetch OSRM route from user → hospital,
   * draw the polyline, and animate the ambulance along it.
   *
   * @param {Object} hospital - Hospital data with lat, lng, name
   */
  async function startPhase2(hospital) {
    tripState = 'phase2_animating';

    overlayTitle.textContent = 'Heading to ' + hospital.name;
    overlayEta.textContent = 'ETA: calculating...';
    etaDisplay.textContent = 'ETA: calculating...';

    showToast('Routing to ' + hospital.name + '...', 'info');

    // Fetch OSRM route: user location → hospital
    var routeData = await fetchOSRMRoute(
      DELHI_CENTER[0], DELHI_CENTER[1],
      hospital.lat, hospital.lng
    );

    if (routeData && routeData.coordinates.length >= 2) {
      var etaMin = Math.ceil(routeData.duration / 60);
      var distKm = (routeData.distance / 1000).toFixed(1);
      overlayEta.textContent = 'ETA: ' + etaMin + ' min (' + distKm + ' km)';
      etaDisplay.textContent = 'Hospital ETA: ' + etaMin + ' min';

      // Draw the new route
      drawRoute(routeData.coordinates);

      // ── Begin Phase 2 animation (forced 90 seconds) ──
      startTimeAnimation(routeData.coordinates, PHASE2_DURATION_MS, function () {
        onPhase2Complete(hospital);
      });

    } else {
      // Fallback straight line
      var fallback = [DELHI_CENTER, [hospital.lat, hospital.lng]];
      drawRoute(fallback);

      tripState = 'phase2_animating';
      startTimeAnimation(fallback, PHASE2_DURATION_MS, function () {
        onPhase2Complete(hospital);
      });
    }
  }

  /**
   * Called when Phase 2 animation finishes.
   * Trip is fully complete.
   */
  function onPhase2Complete(hospital) {
    tripState = 'completed';

    showToast('Arrived at ' + hospital.name + '! Trip complete.', 'success');
    overlayTitle.textContent = 'Arrived at Hospital';
    overlayEta.textContent = 'Trip Complete';
    etaDisplay.textContent = 'Trip Complete';

    // Hide overlay after a delay
    setTimeout(function () {
      statusOverlay.style.display = 'none';
      cleanupTrip();
    }, 4000);
  }

  /**
   * Clean up all map elements after a trip ends.
   */
  function cleanupTrip() {
    stopAnimation();
    activeTripId = null;
    tripState = 'idle';

    if (ambulanceMarker) {
      map.removeLayer(ambulanceMarker);
      ambulanceMarker = null;
    }
    if (routePolyline) {
      map.removeLayer(routePolyline);
      routePolyline = null;
    }

    map.setView(DELHI_CENTER, 14, { animate: true });
    etaDisplay.textContent = 'ETA: -- min';
  }

  // ══════════════════════════════════════════════════
  //  REAL-TIME DRIVER LOCATION (from Socket.io)
  // ══════════════════════════════════════════════════

  function onDriverLocation(data) {
    if (data.eta) {
      // Only update ETA from socket during Phase 1 server-driven updates
      // (our local animation handles ETA display normally)
    }

    // If we receive real GPS coords from the driver, we could
    // override the animation. For now, the local simulation
    // handles movement; in production this would be the real feed.
  }

  // ══════════════════════════════════════════════════
  //  TRIP COMPLETED (from Socket.io server event)
  // ══════════════════════════════════════════════════

  function onTripCompleted(data) {
    showToast('Trip completed!', 'success');
    statusOverlay.style.display = 'none';
    cleanupTrip();
  }

  // ══════════════════════════════════════════════════
  //  HOSPITALS MODAL (with Phase 2 trigger)
  // ══════════════════════════════════════════════════

  hospitalBtn.addEventListener('click', function () {
    renderHospitals();
    hospitalModal.style.display = 'flex';
  });

  hospitalModalClose.addEventListener('click', function () {
    hospitalModal.style.display = 'none';
  });

  hospitalModal.addEventListener('click', function (e) {
    if (e.target === hospitalModal) hospitalModal.style.display = 'none';
  });

  function renderHospitals() {
    hospitalList.innerHTML = '';

    hospitals.forEach(function (h) {
      var li = document.createElement('li');
      li.className = 'ud-hospital-item';
      li.innerHTML =
        '<div class="ud-hospital-item__info">' +
          '<span class="ud-hospital-item__name">' + h.name + '</span>' +
          '<span class="ud-hospital-item__address">' + h.address + '</span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:12px;">' +
          '<span class="ud-hospital-item__distance">' + h.distance + '</span>' +
          '<button class="ud-hospital-item__select-btn">Route</button>' +
        '</div>';

      var routeBtn = li.querySelector('.ud-hospital-item__select-btn');
      routeBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        hospitalModal.style.display = 'none';

        // ── If the ambulance has arrived (Phase 1 done), trigger Phase 2 ──
        if (tripState === 'phase1_arrived') {
          startPhase2(h);
        } else {
          // No active trip or still in Phase 1 — just fly to hospital
          map.flyTo([h.lat, h.lng], 15, { duration: 1.5 });
          showToast('Showing ' + h.name + ' on map', 'info');

          // If there's an active trip and ambulance is still moving,
          // show the hospital ETA as supplementary info
          if (tripState === 'phase1_animating') {
            etaDisplay.textContent = 'Hospital ETA: ' + h.eta;
          }
        }
      });

      hospitalList.appendChild(li);
    });
  }

  // ══════════════════════════════════════════════════
  //  EMERGENCY CONTACTS MODAL (unchanged)
  // ══════════════════════════════════════════════════

  contactsBtn.addEventListener('click', function () {
    loadContacts();
    contactsModal.style.display = 'flex';
  });

  contactsModalClose.addEventListener('click', function () {
    contactsModal.style.display = 'none';
  });

  contactsModal.addEventListener('click', function (e) {
    if (e.target === contactsModal) contactsModal.style.display = 'none';
  });

  async function loadContacts() {
    contactsList.innerHTML = '<p class="ud-contacts-empty">Loading...</p>';
    try {
      var response = await fetch('/api/user/emergency-contacts', {
        headers: { 'Authorization': 'Bearer ' + token }
      });
      if (!response.ok) throw new Error('Failed');
      var contacts = await response.json();
      renderContacts(contacts);
    } catch (err) {
      contactsList.innerHTML = '<p class="ud-contacts-empty">No contacts yet. Add one below!</p>';
    }
  }

  function renderContacts(contacts) {
    contactsList.innerHTML = '';
    if (!contacts || contacts.length === 0) {
      contactsList.innerHTML = '<p class="ud-contacts-empty">No emergency contacts. Add one below!</p>';
      return;
    }
    contacts.forEach(function (c) {
      var div = document.createElement('div');
      div.className = 'ud-contact-item';
      div.innerHTML =
        '<div class="ud-contact-item__info">' +
          '<span class="ud-contact-item__name">' + c.name + '</span>' +
          '<span class="ud-contact-item__phone">' + c.phone + '</span>' +
          (c.relation ? '<span class="ud-contact-item__relation">' + c.relation + '</span>' : '') +
        '</div>' +
        '<button class="ud-contact-item__delete" data-id="' + c._id + '">Remove</button>';
      div.querySelector('.ud-contact-item__delete').addEventListener('click', function () {
        deleteContact(c._id);
      });
      contactsList.appendChild(div);
    });
  }

  addContactBtn.addEventListener('click', async function () {
    var name = document.getElementById('contact-name').value.trim();
    var phone = document.getElementById('contact-phone').value.trim();
    var relation = document.getElementById('contact-relation').value.trim();

    if (!name || !phone) {
      showToast('Name and phone are required.', 'error');
      return;
    }
    addContactBtn.disabled = true;
    addContactBtn.textContent = 'Adding...';
    try {
      var response = await fetch('/api/user/emergency-contacts/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ name: name, phone: phone, relation: relation })
      });
      var result = await response.json();
      if (response.ok) {
        renderContacts(result.contacts);
        document.getElementById('contact-name').value = '';
        document.getElementById('contact-phone').value = '';
        document.getElementById('contact-relation').value = '';
        showToast('Contact added!', 'success');
      } else {
        showToast(result.error || 'Failed.', 'error');
      }
    } catch (err) {
      showToast('Network error.', 'error');
    } finally {
      addContactBtn.disabled = false;
      addContactBtn.textContent = '+ Add Contact';
    }
  });

  async function deleteContact(contactId) {
    try {
      var response = await fetch('/api/user/emergency-contacts/' + contactId, {
        method: 'DELETE',
        headers: { 'Authorization': 'Bearer ' + token }
      });
      var result = await response.json();
      if (response.ok) {
        renderContacts(result.contacts);
        showToast('Contact removed.', 'info');
      } else { showToast('Failed.', 'error'); }
    } catch (err) { showToast('Network error.', 'error'); }
  }

  // ══════════════════════════════════════════════════
  //  PROFILE / LOGOUT
  // ══════════════════════════════════════════════════

  profileBtn.addEventListener('click', function () {
    if (confirm('Logout from Lifeline?')) {
      if (socket) socket.disconnect();
      localStorage.removeItem('lifeline_token');
      localStorage.removeItem('lifeline_role');
      localStorage.removeItem('lifeline_user');
      window.location.href = './index.html';
    }
  });

  // ══════════════════════════════════════════════════
  //  TOAST
  // ══════════════════════════════════════════════════

  function showToast(message, type) {
    var t = document.querySelector('.ud-toast');
    if (t) t.remove();
    var toast = document.createElement('div');
    toast.className = 'ud-toast';
    toast.textContent = message;
    var colors = { success: '#27ae60', error: '#c0392b', info: '#2e6cad' };
    toast.style.cssText =
      'position:fixed;top:80px;left:50%;transform:translateX(-50%);' +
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

})();
