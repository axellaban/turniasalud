import type postgres from "postgres";

/** Temporary bridge for an online database move. Disabled unless explicitly configured.
 * Each operation holds the source barrier until its commit, including operations on
 * the destination. The operator can drain queries, copy the final delta and flip the
 * control row atomically. Never cache the phase in a serverless instance.
 */
export function handoffSql(primary: postgres.Sql, destination: postgres.Sql): postgres.Sql {
  type Client = postgres.Sql | postgres.TransactionSql;
  const route = <T>(run: (client: Client) => Promise<T>): Promise<T> => primary.begin(async tx => {
    await tx`select pg_advisory_xact_lock_shared(782341, 20261214)`;
    const [control] = await tx`select phase from turnia_migration.control where id = 1 for share`;
    if (control?.phase === "primary") return run(tx);
    if (control?.phase === "destination") return run(destination);
    throw new Error("Database handoff control is missing or invalid");
  }) as Promise<T>;

  // postgres.js queries are lazy and are also SQL fragments. Keep the original
  // Query object (strings/args/constructor), replacing only execution. Returning
  // an async function here would silently break nested tagged SQL fragments.
  const wrap = (query: unknown, create: (client: Client) => Promise<unknown>) => {
    const q = query as {
      executed: boolean; handle: () => Promise<void>;
      resolve: (value: unknown) => void; reject: (error: unknown) => void;
    };
    q.handle = async () => {
      if (q.executed) return;
      q.executed = true;
      await 1;
      try { q.resolve(await route(create)); } catch (error) { q.reject(error); }
    };
    return query;
  };
  const invoke = (client: Client, args: unknown[]) => Reflect.apply(client, undefined, args);
  return new Proxy(primary, {
    apply: (_target, _this, args) => {
      const query = invoke(primary, args);
      if (!Array.isArray((args[0] as TemplateStringsArray | undefined)?.raw)) return query;
      return wrap(query, async client => invoke(client, args));
    },
    get: (target, prop) => {
      if (prop === "begin") return (...args: unknown[]) => {
        const callback = args.at(-1);
        if (args.length !== 1 || typeof callback !== "function") {
          throw new Error("Database handoff supports begin(callback) only");
        }
        return route(async client => client === destination
          ? destination.begin(callback as (tx: postgres.TransactionSql) => Promise<unknown>)
          : callback(client));
      };
      if (["unsafe", "file", "reserve", "listen", "subscribe", "notify", "largeObject"].includes(String(prop))) {
        throw new Error(`Database handoff does not support ${String(prop)}`);
      }
      return Reflect.get(target, prop);
    },
  });
}
