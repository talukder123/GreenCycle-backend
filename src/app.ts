
import express from "express";
import cors from "cors";
import categoriesRouter from "./modules/categories/categories.routes.js";
import uploadsRouter from "./modules/uploads/uploads.routes.js";

const app = express();

// Middlewares
app.use(cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api/categories", categoriesRouter);
app.use("/api/uploads", uploadsRouter);

app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "GreenCycle API is running!",
    });
});

export default app;