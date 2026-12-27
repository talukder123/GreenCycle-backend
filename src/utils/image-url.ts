const TRUSTED_IMAGE_HOSTS = new Set(["i.ibb.co"]);

export function isTrustedUploadedImageUrl(value: string): boolean {
    try {
        const url = new URL(value);

        return (
            url.protocol === "https:" &&
            TRUSTED_IMAGE_HOSTS.has(url.hostname.toLowerCase())
        );
    } catch {
        return false;
    }
}
