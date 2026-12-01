// routes/booking.js
import express from "express";
import mongoose from "mongoose";
import Booking from "../models/Booking.js";
import Car from "../models/Car.js";
import { isMailConfigured } from "../utils/mailer.js";
import { sendBookingEmails } from "../utils/bookingMailer.js";
import { protect } from "../middleware/auth.js";

const router = express.Router();

// POST /api/bookings — Book a car
router.post("/", protect, async (req, res) => {
  try {
    const { carId, phone, appointmentDate, message } = req.body;

    if (!mongoose.Types.ObjectId.isValid(carId)) {
      return res.status(400).json({ message: "Invalid car listing." });
    }

    const normalizedPhone = typeof phone === "string" ? phone.trim() : "";
    const phoneDigits = normalizedPhone.replace(/\D/g, "");
    const appointment = new Date(appointmentDate);
    if (!normalizedPhone || !appointmentDate) {
      return res.status(400).json({ message: "Phone and appointment date are required." });
    }
    if (!/^[+()\d\s-]+$/.test(normalizedPhone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
      return res.status(400).json({ message: "Enter a valid phone number." });
    }
    if (Number.isNaN(appointment.getTime()) || appointment <= new Date()) {
      return res.status(400).json({ message: "Choose a valid future appointment date and time." });
    }
    if (typeof message === "string" && message.length > 1000) {
      return res.status(400).json({ message: "Message must be 1000 characters or fewer." });
    }

    const car = await Car.findById(carId);
    if (!car) return res.status(404).json({ message: "Car not found" });
    if (car.type !== "new") {
      return res.status(400).json({ message: "Only new cars can be booked here." });
    }

    const existing = await Booking.findOne({ car: carId, status: { $ne: "cancelled" } });
    if (existing || car.isAvailable === false) {
      return res.status(409).json({ message: "Car is already booked" });
    }

    const reservedCar = await Car.findOneAndUpdate(
      { _id: carId, type: "new", isAvailable: { $ne: false } },
      { $set: { isAvailable: false } },
      { new: true }
    );
    if (!reservedCar) {
      return res.status(409).json({ message: "Car is already booked" });
    }

    const emailConfigured = isMailConfigured();
    let emailStatus = emailConfigured ? "queued" : "not_configured";
    let booking;
    try {
      booking = await Booking.create({
        car: carId,
        user: req.user._id,
        phone: normalizedPhone,
        appointmentDate: appointment,
        message: typeof message === "string" ? message.trim() : "",
        emailStatus,
      });
    } catch (error) {
      await Car.updateOne({ _id: carId }, { $set: { isAvailable: true } });
      throw error;
    }

    if (emailConfigured) {
      emailStatus = await sendBookingEmails({ booking, user: req.user, car });
      try {
        await Booking.updateOne({ _id: booking._id }, { $set: { emailStatus } });
      } catch (error) {
        console.error("Could not save booking email status:", error.message);
      }
    }
    booking.emailStatus = emailStatus;
    res.status(201).json({ message: "Booking request submitted", booking, emailStatus });
  } catch (err) {
    console.error("New-car booking failed:", err.message);
    if (!res.headersSent) {
      res.status(500).json({ message: "Unable to complete the booking. Please try again." });
    }
  }
});

// GET /api/bookings/my — Get logged-in user's bookings
router.get("/my", protect, async (req, res) => {
  try {
    const bookings = await Booking.find({ user: req.user._id })
      .populate("car", "name brand image price type")
      .sort({ createdAt: -1 });
    res.json(bookings);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

export default router;
