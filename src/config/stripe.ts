import Stripe from "stripe";
import "dotenv/config";

let stripeClient: Stripe | null = null;

export function getStripeClient(): Stripe {
    const secretKey = process.env.STRIPE_SECRET_KEY;

    if (!secretKey) {
        throw new Error("Stripe is not configured on the server.");
    }

    if (!stripeClient) {
        stripeClient = new Stripe(secretKey);
    }

    return stripeClient;
}

export function getStripeWebhookSecret(): string {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!webhookSecret) {
        throw new Error("Stripe webhook secret is not configured on the server.");
    }

    return webhookSecret;
}
