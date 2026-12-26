
const express = require("express");
const router = express.Router();

const {
    registerUser,
    verifyEmailOtp,
    resendEmailOtp
} = require("../controllers/auth.controller");

// Registration
router.post("/register", registerUser);

// Email OTP verification
router.post("/verify-email", verifyEmailOtp);

// Resend Email OTP
router.post("/resend-otp", resendEmailOtp);

module.exports = router;
