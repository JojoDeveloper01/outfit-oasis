import { getSecret } from "astro:env/server";
const config = {
    CLIENT_ID: getSecret("CLIENT_ID"),
    CLIENT_SECRET: getSecret("CLIENT_SECRET"),
    REDIRECT_URI: getSecret("REDIRECT_URI"),
    REFRESH_TOKEN: getSecret("REFRESH_TOKEN"),
    EMAIL: getSecret("EMAIL"),
};

export default config;