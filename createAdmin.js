
// import mongoose from "mongoose";
// import bcrypt from "bcryptjs";
// import dotenv from "dotenv";
// import dns from "node:dns";
// import User from "./src/models/User.js";

// dotenv.config();
// dns.setServers(["8.8.8.8", "8.8.4.4"]);
// async function createAdmin() {
//   try {
//     await mongoose.connect(process.env.MONGODB_URI);
//     const name = "Website Admin";
// const email="heer50162@gmail.com";
// const password ="YourNewStrongPasswordheer2115";

    
//     const existing = await User.findOne({ email });

//     if (existing) {
//       existing.role = "admin";
//       await existing.save();
//       console.log("Existing account promoted to admin.");
//     } else {
//       const passwordHash = await bcrypt.hash(password, 12);

//       await User.create({
//         name,
//         email,
//         passwordHash,
//         role: "admin"
//       });

//       console.log("Admin account created successfully.");
//     }

//     console.log("Admin email:", email);
//     console.log("Admin password:", password);
//   } catch (error) {
//     console.error("Admin setup failed:", error.message);
//   } finally {
//     await mongoose.disconnect();
//   }
// }

// createAdmin();





import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import dns from "node:dns";
import User from "./src/models/User.js";

dotenv.config();

dns.setServers(["8.8.8.8", "8.8.4.4"]);

async function createAdmin() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    const name = "Website Admin";
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;

    if (!email || !password) {
      throw new Error("ADMIN_EMAIL or ADMIN_PASSWORD is missing.");
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const existing = await User.findOne({ email });

    if (existing) {
      existing.name = name;
      existing.role = "admin";
      existing.passwordHash = passwordHash;

      await existing.save();

      console.log("Existing account updated to admin.");
    } else {
      await User.create({
        name,
        email,
        passwordHash,
        role: "admin"
      });

      console.log("Admin account created successfully.");
    }

    console.log("Admin email:", email);
    console.log("Admin setup completed.");

  } catch (error) {
    console.error("Admin setup failed:", error.message);
  } finally {
    await mongoose.disconnect();
  }
}

createAdmin();
