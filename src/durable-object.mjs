import {PersistentCoordinator} from './sec-coordinator.mjs';
// Fetch-only Durable Object. No reservation or cache mutation endpoint is exposed.
export class SecCoordinator {
  constructor(ctx) { this.coordinator = new PersistentCoordinator(ctx.storage); }
  async fetch(request) {
    if (request.method !== 'GET' || new URL(request.url).pathname !== '/status') return new Response(null,{status:404});
    try { return Response.json(await this.coordinator.status(),{headers:{'cache-control':'no-store'}}); }
    catch { return Response.json({error:'Coordinator unavailable'},{status:503}); }
  }
}
