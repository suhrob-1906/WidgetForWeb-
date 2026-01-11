const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const connectDB = async () => {
    try {
        const conn = await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/secret_chat', {
            useNewUrlParser: true,
            useUnifiedTopology: true,
            maxPoolSize: 50, // Higher pool size for 5000+ users
        });

        console.log(`✓ MongoDB Connected: ${conn.connection.host}`);

        // Create default admin if not exists
        const User = require('../models/User');
        const adminExists = await User.findOne({ role: 'ADMIN' });

        if (!adminExists) {
            const password_hash = await bcrypt.hash('admin123', 10);
            await User.create({
                username: 'admin',
                password_hash,
                role: 'ADMIN'
            });
            console.log('✓ Default admin created: admin / admin123');
        }

    } catch (error) {
        console.error(`Error connecting to MongoDB: ${error.message}`);
        process.exit(1);
    }
};

module.exports = connectDB;
