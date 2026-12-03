const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const env = require('./config/env');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { sendSuccess } = require('./utils/errors');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const sportRoutes = require('./routes/sports');
const venueRoutes = require('./routes/venues');
const facilityRoutes = require('./routes/facilities');
const bookingRoutes = require('./routes/bookings');
const paymentRoutes = require('./routes/payments');
const competitionRoutes = require('./routes/competitions');
const registrationRoutes = require('./routes/registrations');
const teamRoutes = require('./routes/teams');
const reviewRoutes = require('./routes/reviews');
const supportRoutes = require('./routes/support');
const notificationRoutes = require('./routes/notifications');
const announcementRoutes = require('./routes/announcements');
const adminRoutes = require('./routes/admin');

const app = express();

app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
if (env.nodeEnv !== 'test') app.use(morgan('dev'));

app.get('/api/v1/health', (req, res) => {
  return sendSuccess(res, 200, {
    status: 'ok',
    service: 'hamroarena-api',
    timezone: 'Asia/Kathmandu',
    currency: 'NPR',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/sports', sportRoutes);
app.use('/api/v1/venues', venueRoutes);
app.use('/api/v1/facilities', facilityRoutes);
app.use('/api/v1/bookings', bookingRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/competitions', competitionRoutes);
app.use('/api/v1/registrations', registrationRoutes);
app.use('/api/v1/teams', teamRoutes);
app.use('/api/v1/reviews', reviewRoutes);
app.use('/api/v1/support', supportRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/announcements', announcementRoutes);
app.use('/api/v1/admin', adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
