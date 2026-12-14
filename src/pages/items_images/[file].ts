import type { APIRoute } from "astro";
import { serveUpload } from "@lib/uploads";

export const GET: APIRoute = ({ params }) => serveUpload("items_images", params.file);
