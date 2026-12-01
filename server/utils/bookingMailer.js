import { getBookingNotificationEmail, isMailConfigured, sendEmail } from "./mailer.js";

export async function sendBookingEmails({ booking, user, car }) {
  if (!isMailConfigured()) return "not_configured";

  const appointment = new Date(booking.appointmentDate).toISOString();
  const results = await Promise.allSettled([
    sendEmail(
      user.email,
      "Booking Request Received — CarBazaar",
      `Hi ${user.name},\n\nYour booking request for "${car.name}" (${car.brand}) has been received and is awaiting dealership confirmation.\n\nAppointment Details:\nDate: ${appointment}\nPhone: ${booking.phone}\n\nThank you for using CarBazaar.`
    ),
    sendEmail(
      getBookingNotificationEmail(),
      "New Car Booking — CarBazaar",
      `New booking request received!\n\nCar: ${car.name} (${car.brand})\nBooked by: ${user.name} (${user.email})\nPhone: ${booking.phone}\nDate: ${appointment}\nMessage: ${booking.message || "N/A"}\nBooking ID: ${booking._id}`
    ),
  ]);
  const failures = results.filter((result) => result.status === "rejected");

  failures.forEach((result) => {
    console.error("Booking email failed:", result.reason?.message || result.reason);
  });

  if (failures.length === 0) return "sent";
  return failures.length === results.length ? "failed" : "partial";
}
