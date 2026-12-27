
import "dotenv/config";
import app from "./app.js";
import { connectToMongoDB } from "./config/database.js";
import { ensureAreaIndexes } from "./modules/areas/areas.model.js";
import { ensureRequestIndexes } from "./modules/requests/requests.model.js";
import { ensurePaymentIndexes } from "./modules/payments/payments.model.js";
import { ensureNotificationIndexes } from "./modules/notifications/notifications.model.js";
import { ensureRecyclingCenterIndexes } from "./modules/recyclingCenters/recyclingCenters.model.js";

const PORT = process.env.PORT || 5000;

async function startServer() {
    try {
        await connectToMongoDB();
        await ensureAreaIndexes();
        await ensureRecyclingCenterIndexes();
        await ensureRequestIndexes();
        await ensurePaymentIndexes();
        await ensureNotificationIndexes();

        app.listen(PORT, () => {
            console.log(`GreenCycle server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Server startup failed:", error);
        process.exit(1);
    }
}

startServer();