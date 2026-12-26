
const prisma = require("../config/prisma");
const bcrypt = require("bcryptjs");

const {
    generateOtp,
    hashOtp,
    verifyOtpHash
} = require("../utils/otp");

const { sendOtpEmail } = require("../services/email.service");

// ========================================
// REGISTER USER AND SEND EMAIL OTP
// ========================================

const registerUser = async (req, res) => {
    try {
        const { name, email, password } = req.body;

        // Validate required fields
        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "Name, email and password are required"
            });
        }

        // Validate input types
        if (
            typeof name !== "string" ||
            typeof email !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid input format"
            });
        }

        const cleanName = name.trim();
        const cleanEmail = email.trim().toLowerCase();

        if (!cleanName || cleanName.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Name must be between 1 and 100 characters"
            });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid email address"
            });
        }

        if (password.length < 8 || password.length > 72) {
            return res.status(400).json({
                success: false,
                message: "Password must be 8–72 characters"
            });
        }

        // Check existing email
        const existingUser = await prisma.users.findUnique({
            where: { email: cleanEmail }
        });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "Email is already registered"
            });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, 12);

        // Generate and hash OTP
        const otp = generateOtp();
        const otpHash = hashOtp(otp);

        // OTP expires after 5 minutes
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

        // Create user and OTP in one transaction
        const user = await prisma.$transaction(async (tx) => {
            const newUser = await tx.users.create({
                data: {
                    fullName: cleanName,
                    email: cleanEmail,
                    password: hashedPassword,
                    approvalStatus: "PENDING",
                    isEmailVerified: false,
                    role: "user"
                }
            });

            await tx.emailVerificationOtp.create({
                data: {
                    userId: newUser.id,
                    codeHash: otpHash,
                    expiresAt
                }
            });

            return newUser;
        });

        // Send OTP email
        try {
            await sendOtpEmail(cleanEmail, otp);
        } catch (emailError) {
            // Delete user and associated OTP if email fails
            await prisma.users.delete({
                where: { id: user.id }
            });

            console.error("OTP email error:", emailError.message);

            return res.status(503).json({
                success: false,
                message: "Unable to send verification email. Please try again."
            });
        }

        return res.status(201).json({
            success: true,
            message: "Registration successful. Please check your email for the verification code.",
            user: {
                id: user.id,
                fullName: user.fullName,
                email: user.email,
                approvalStatus: user.approvalStatus,
                isEmailVerified: user.isEmailVerified,
                role: user.role,
                createdAt: user.createdAt
            }
        });

    } catch (error) {
        console.error("Registration error:", error);

        if (error.code === "P2002") {
            return res.status(409).json({
                success: false,
                message: "Email is already registered"
            });
        }

        return res.status(500).json({
            success: false,
            message: "Something went wrong during registration"
        });
    }
};


// ========================================
// VERIFY EMAIL OTP
// ========================================

const verifyEmailOtp = async (req, res) => {
    try {
        const { email, otp } = req.body;

        // Validate input
        if (
            typeof email !== "string" ||
            typeof otp !== "string" ||
            !/^\d{6}$/.test(otp)
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid six-digit OTP"
            });
        }

        const cleanEmail = email.trim().toLowerCase();

        // Find user and OTP
        const user = await prisma.users.findUnique({
            where: { email: cleanEmail },
            include: {
                emailVerificationOtp: true
            }
        });

        if (!user || user.isEmailVerified || !user.emailVerificationOtp) {
            return res.status(400).json({
                success: false,
                message: "Invalid or expired OTP"
            });
        }

        const otpRecord = user.emailVerificationOtp;

        // Check maximum attempts
        if (otpRecord.attempts >= 5) {
            await prisma.emailVerificationOtp.deleteMany({
                where: { userId: user.id }
            });

            return res.status(429).json({
                success: false,
                message: "Too many incorrect attempts. Please register again."
            });
        }

        // Check OTP expiry
        if (Date.now() > otpRecord.expiresAt.getTime()) {
            await prisma.emailVerificationOtp.deleteMany({
                where: { userId: user.id }
            });

            return res.status(400).json({
                success: false,
                message: "OTP has expired. Please request a new one."
            });
        }

        // Verify OTP hash
        if (!verifyOtpHash(otp, otpRecord.codeHash)) {
            const result = await prisma.emailVerificationOtp.updateMany({
                where: {
                    userId: user.id,
                    attempts: { lt: 5 }
                },
                data: {
                    attempts: { increment: 1 }
                }
            });

            if (result.count === 0) {
                return res.status(429).json({
                    success: false,
                    message: "Too many incorrect attempts. Please register again."
                });
            }

            return res.status(400).json({
                success: false,
                message: "Incorrect OTP"
            });
        }

        // Verify email and remove OTP
        await prisma.$transaction([
            prisma.users.update({
                where: { id: user.id },
                data: { isEmailVerified: true }
            }),

            prisma.emailVerificationOtp.delete({
                where: { userId: user.id }
            })
        ]);

        return res.status(200).json({
            success: true,
            message: "Email verified successfully. Your account is awaiting admin approval."
        });

    } catch (error) {
        console.error("OTP verification error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong during OTP verification"
        });
    }
};

const resendEmailOtp = async (req, res) => {
    try {
        const { email } = req.body;

        if (typeof email !== "string" || !email.trim()) {
            return res.status(400).json({
                success: false,
                message: "Valid email address is required"
            });
        }

        const cleanEmail = email.trim().toLowerCase();

        const user = await prisma.users.findUnique({
            where: { email: cleanEmail },
            include: {
                emailVerificationOtp: true
            }
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Account not found"
            });
        }

        if (user.isEmailVerified) {
            return res.status(400).json({
                success: false,
                message: "Email is already verified"
            });
        }

        const existingOtp = user.emailVerificationOtp;

        // Enforce 60-second resend cooldown
        if (existingOtp) {
            const elapsed =
                Date.now() - existingOtp.lastSentAt.getTime();

            if (elapsed < 60 * 1000) {
                const remaining = Math.ceil(
                    (60 * 1000 - elapsed) / 1000
                );

                return res.status(429).json({
                    success: false,
                    message: `Please wait ${remaining} seconds before requesting another OTP.`
                });
            }
        }

        const otp = generateOtp();
        const otpHash = hashOtp(otp);
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

        // Save the new OTP
        if (existingOtp) {
            await prisma.emailVerificationOtp.update({
                where: { userId: user.id },
                data: {
                    codeHash: otpHash,
                    expiresAt,
                    attempts: 0,
                    lastSentAt: new Date()
                }
            });
        } else {
            await prisma.emailVerificationOtp.create({
                data: {
                    userId: user.id,
                    codeHash: otpHash,
                    expiresAt,
                    attempts: 0,
                    lastSentAt: new Date()
                }
            });
        }

        // Send new OTP through Brevo
        try {
            await sendOtpEmail(cleanEmail, otp);
        } catch (emailError) {
            console.error("Resend OTP email error:", emailError.message);

            return res.status(503).json({
                success: false,
                message: "Unable to send OTP. Please try again later."
            });
        }

        return res.status(200).json({
            success: true,
            message: "A new verification code has been sent to your email."
        });

    } catch (error) {
        console.error("Resend OTP error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong while resending OTP"
        });
    }
};




// ========================================
// EXPORT CONTROLLERS
// ========================================

module.exports = {
    registerUser,
    verifyEmailOtp,
    resendEmailOtp
};