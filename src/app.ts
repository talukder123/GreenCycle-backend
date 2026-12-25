
import express from "express";
import cors from "cors";
import categoriesRouter from "./modules/categories/categories.routes.js";
import uploadsRouter from "./modules/uploads/uploads.routes.js";
import areasRouter from "./modules/areas/areas.routes.js";
import usersRouter from "./modules/users/users.routes.js";
import operatorsRouter from "./modules/operators/operators.routes.js";
import requestsRouter from "./modules/requests/requests.routes.js";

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
app.use("/api/areas", areasRouter);
app.use("/api/users", usersRouter);
app.use("/api/operators", operatorsRouter);
app.use("/api/requests", requestsRouter);

app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "GreenCycle API is running!",
    });
});

export default app;