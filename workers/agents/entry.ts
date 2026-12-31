import { Agent } from 'agents'

declare global {
  namespace Cloudflare {
    interface Env {
      MEMORY: DurableObjectNamespace<MemoryAgent>
    }
  }
}

type Preferences = { units: 'metric' | 'imperial' | null }

export class MemoryAgent extends Agent<Cloudflare.Env, Preferences> {
  initialState: Preferences = { units: null }
  // This field lives only in memory. The SDK persists state separately in SQLite.
  private readonly instance = crypto.randomUUID()

  async snapshot() {
    const jobs = await this.listSchedules()
    return {
      instance: this.instance,
      units: this.state.units,
      reminders: jobs.filter((job) => job.callback === 'remind').length,
    }
  }

  async respond(message: string) {
    if (message === 'Use metric units.' || message === 'Use imperial units.') {
      this.setState({ units: message === 'Use metric units.' ? 'metric' : 'imperial' })
      return 'Saved.'
    }
    if (message === 'Remind me to check the forecast.') {
      await this.schedule(3600, 'remind', 'forecast', { idempotent: true })
      return 'Reminder set.'
    }
    return this.state.units ?? 'No preference saved.'
  }

  async remind(topic: string) {
    console.log('Reminder', topic)
  }
}

export default { fetch: () => new Response(null, { status: 404 }) }
