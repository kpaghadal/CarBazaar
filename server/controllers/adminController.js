// controllers/adminController.js
// Admin-only operations — accessed via routes guarded by both protect + adminOnly.
// Admins can view and delete any user (except themselves) and view all car listings.

import User from "../models/User.js";
import Car from "../models/Car.js";
import Booking from "../models/Booking.js";
import mongoose from "mongoose";
import {
  getBookingNotificationEmail,
  isMailConfigured,
  sendEmail,
  verifyMailConnection,
} from "../utils/mailer.js";
import { sendBookingEmails } from "../utils/bookingMailer.js";

// ─── GET /api/admin/users ──────────────────────────────────────────────────
// Returns a list of all registered users (passwords excluded).
export const getAllUsers = async (req, res, next) => {
  try {
    const users = await User.find().select("-password").sort({ createdAt: -1 });
    res.json(users);
  } catch (error) {
    next(error);
  }
};

// ─── DELETE /api/admin/user/:id ────────────────────────────────────────────
// Deletes a user account. Admins cannot delete themselves.
export const deleteUser = async (req, res, next) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      res.status(400);
      throw new Error("Admins cannot delete their own account");
    }

    const user = await User.findByIdAndDelete(req.params.id);

    if (!user) {
      res.status(404);
      throw new Error("User not found");
    }

    res.json({ message: `User ${user.email} deleted successfully` });
  } catch (error) {
    next(error);
  }
};

// ─── GET /api/admin/cars ────────────────────────────────────────────────────
// Returns all car listings with full seller details for admin review.
export const getAllCarsAdmin = async (req, res, next) => {
  try {
    const cars = await Car.find()
      .populate("seller", "name email role")
      .sort({ createdAt: -1 });
    res.json(cars);
  } catch (error) {
    next(error);
  }
};

// ─── GET /api/admin/bookings ───────────────────────────────────────────────
// Returns all bookings globally for the admin, populated with car and user info
export const getAllBookingsAdmin = async (req, res, next) => {
  try {
    const bookings = await Booking.find()
      .populate("car", "name brand image price type")
      .populate("user", "name email phone")
      .sort({ createdAt: -1 });
    res.json(bookings);
  } catch (error) {
    next(error);
  }
};

// ─── PATCH /api/admin/bookings/:id/status ──────────────────────────────────
// Cancelling a booking makes the car available for a new request.
export const updateBookingStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400);
      throw new Error("Invalid booking ID");
    }
    if (!["confirmed", "cancelled"].includes(status)) {
      res.status(400);
      throw new Error("Status must be confirmed or cancelled");
    }

    const currentStatuses = status === "confirmed" ? ["pending"] : ["pending", "confirmed"];
    const booking = await Booking.findOneAndUpdate(
      { _id: req.params.id, status: { $in: currentStatuses } },
      { $set: { status } },
      { new: true, runValidators: true }
    );
    if (!booking) {
      const currentBooking = await Booking.findById(req.params.id);
      if (!currentBooking) {
        res.status(404);
        throw new Error("Booking not found");
      }
      res.status(409);
      throw new Error(`Booking is already ${currentBooking.status}`);
    }

    if (status === "cancelled") {
      await Car.updateOne({ _id: booking.car }, { $set: { isAvailable: true } });
    }

    res.json(booking);
  } catch (error) {
    next(error);
  }
};

// ─── POST /api/admin/bookings/:id/resend-email ─────────────────────────────
// Retries confirmation emails for a booking after mail configuration is fixed.
export const resendBookingEmails = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400);
      throw new Error("Invalid booking ID");
    }
    if (!isMailConfigured()) {
      res.status(503);
      throw new Error("Email is not configured on the server");
    }

    const booking = await Booking.findById(req.params.id)
      .populate("car", "name brand")
      .populate("user", "name email");
    if (!booking) {
      res.status(404);
      throw new Error("Booking not found");
    }
    if (!booking.car || !booking.user?.email) {
      res.status(409);
      throw new Error("Booking is missing car or customer email details");
    }
    if (booking.emailStatus === "queued") {
      res.status(409);
      throw new Error("Booking emails are already being sent");
    }

    const queued = await Booking.findOneAndUpdate(
      { _id: booking._id, emailStatus: { $ne: "queued" } },
      { $set: { emailStatus: "queued" } },
      { new: true }
    );
    if (!queued) {
      res.status(409);
      throw new Error("Booking emails are already being sent");
    }

    const emailStatus = await sendBookingEmails({ booking, user: booking.user, car: booking.car });
    try {
      await Booking.updateOne({ _id: booking._id }, { $set: { emailStatus } });
    } catch (error) {
      console.error("Could not save booking email status:", error.message);
    }
    res.json({ message: "Booking email delivery finished", emailStatus });
  } catch (error) {
    next(error);
  }
};

// ─── POST /api/admin/mail/test ────────────────────────────────────────────
// Verifies SMTP credentials and sends a test message to the notification mailbox.
export const testMailConfiguration = async (req, res) => {
  if (!isMailConfigured()) {
    return res.status(503).json({
      message: "Set SMTP_USER and SMTP_PASS (or legacy EMAIL and EMAIL_PASS) in the backend environment.",
    });
  }

  try {
    const recipient = getBookingNotificationEmail();
    if (!recipient) {
      return res.status(503).json({ message: "Set BOOKING_NOTIFICATION_EMAIL for test and booking alerts." });
    }
    await verifyMailConnection();
    await sendEmail(
      recipient,
      "CarBazaar mail test",
      "CarBazaar successfully sent this test message using the configured mail settings."
    );
    return res.json({ message: `Test email sent to ${recipient}.` });
  } catch (error) {
    console.error("Admin email test failed:", error.message);
    return res.status(502).json({ message: `Email test failed: ${error.message}` });
  }
};
