
import "dotenv/config";
import app from "./app.js";
import { connectToMongoDB } from "./config/database.js";
import { ensureAreaIndexes } from "./modules/areas/areas.model.js";

const PORT = process.env.PORT || 5000;

async function startServer() {
    try {
        await connectToMongoDB();
        await ensureAreaIndexes();

        app.listen(PORT, () => {
            console.log(`GreenCycle server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Server startup failed:", error);
        process.exit(1);
    }
}

startServer();