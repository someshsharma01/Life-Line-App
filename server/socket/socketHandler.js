/* ===================================================
   LIFELINE — Socket.io Handler (Real-Time Engine)
   =================================================== */
const Driver = require('../models/Driver');
const User = require('../models/User');
const Trip = require('../models/Trip');

function initSocket(io) {
  io.on('connection', (socket) => {
    console.log(`🔌 Socket connected: ${socket.id}`);

    /* ── Driver goes online ── */
    socket.on('driver:online', async (data) => {
      try {
        const { driverId, location } = data;
        await Driver.findByIdAndUpdate(driverId, {
          isOnline: true,
          socketId: socket.id,
          location: location || { lat: 28.6139, lng: 77.2090 }
        });
        socket.join('drivers-online');
        socket.driverId = driverId;
        console.log(`🟢 Driver ${driverId} is ONLINE`);
      } catch (err) {
        console.error('driver:online error:', err.message);
      }
    });

    /* ── Driver goes offline ── */
    socket.on('driver:offline', async (data) => {
      try {
        const { driverId } = data;
        await Driver.findByIdAndUpdate(driverId, {
          isOnline: false,
          socketId: null
        });
        socket.leave('drivers-online');
        console.log(`🔴 Driver ${driverId} is OFFLINE`);
      } catch (err) {
        console.error('driver:offline error:', err.message);
      }
    });

    /* ── User requests a ride ── */
    socket.on('ride:request', async (data) => {
      try {
        const { userId, tripId, pickupAddress, pickupLocation, patientInfo } = data;

        // Store user's socketId
        await User.findByIdAndUpdate(userId, { socketId: socket.id });
        socket.userId = userId;
        socket.activeTripId = tripId;

        // Broadcast to all online drivers
        const payload = {
          tripId,
          userId,
          pickupAddress,
          pickupLocation: pickupLocation || { lat: 28.6139, lng: 77.2090 },
          patientInfo: patientInfo || {},
          distance: (Math.random() * 5 + 0.5).toFixed(1) + ' km',
          eta: Math.floor(Math.random() * 10 + 3) + ' min'
        };

        io.to('drivers-online').emit('ride:incoming', payload);
        console.log(`🚨 Ride request from user ${userId} broadcast to online drivers`);
      } catch (err) {
        console.error('ride:request error:', err.message);
      }
    });

    /* ── Driver accepts ride ── */
    socket.on('ride:accept', async (data) => {
      try {
        const { driverId, tripId, userId } = data;

        // Update trip in DB
        const driver = await Driver.findById(driverId);
        await Trip.findByIdAndUpdate(tripId, {
          driverId,
          status: 'accepted',
          distance: data.distance || '',
          eta: data.eta || ''
        });

        // Notify the specific user
        const user = await User.findById(userId);
        if (user && user.socketId) {
          io.to(user.socketId).emit('ride:accepted', {
            tripId,
            driverId,
            driverName: driver ? driver.name : 'Driver',
            ambulanceNumber: driver ? driver.ambulanceNumber : '',
            driverLocation: driver ? driver.location : { lat: 28.6139, lng: 77.2090 },
            eta: data.eta || '5 min'
          });
        }

        // Tell other drivers this ride is taken
        socket.to('drivers-online').emit('ride:taken', { tripId });
        console.log(`✅ Driver ${driverId} accepted trip ${tripId}`);
      } catch (err) {
        console.error('ride:accept error:', err.message);
      }
    });

    /* ── Driver sends live location ── */
    socket.on('driver:location', async (data) => {
      try {
        const { driverId, tripId, lat, lng } = data;

        // Update driver location in DB
        await Driver.findByIdAndUpdate(driverId, { location: { lat, lng } });

        // Find the trip and notify the user
        const trip = await Trip.findById(tripId);
        if (trip) {
          const user = await User.findById(trip.userId);
          if (user && user.socketId) {
            io.to(user.socketId).emit('driver:location:update', {
              tripId, lat, lng,
              eta: data.eta || ''
            });
          }
        }
      } catch (err) {
        console.error('driver:location error:', err.message);
      }
    });

    /* ── Trip completed ── */
    socket.on('trip:complete', async (data) => {
      try {
        const { tripId } = data;
        await Trip.findByIdAndUpdate(tripId, { status: 'completed' });

        const trip = await Trip.findById(tripId);
        if (trip) {
          const user = await User.findById(trip.userId);
          if (user && user.socketId) {
            io.to(user.socketId).emit('trip:completed', { tripId });
          }
        }
        console.log(`🏁 Trip ${tripId} completed`);
      } catch (err) {
        console.error('trip:complete error:', err.message);
      }
    });

    /* ── Disconnect ── */
    socket.on('disconnect', async () => {
      try {
        if (socket.driverId) {
          await Driver.findByIdAndUpdate(socket.driverId, {
            isOnline: false,
            socketId: null
          });
          console.log(`🔴 Driver ${socket.driverId} disconnected → offline`);
        }
      } catch (err) {
        console.error('disconnect error:', err.message);
      }
      console.log(`🔌 Socket disconnected: ${socket.id}`);
    });
  });
}

module.exports = initSocket;
