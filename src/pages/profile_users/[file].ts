import type { APIRoute } from "astro";
import { serveUpload } from "@lib/uploads";

export const GET: APIRoute = ({ params }) => serveUpload("profile_users", params.file);
