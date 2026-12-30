/** Fehler von REST/MCP mit HTTP-Status; die Meldung geht an den Aufrufer. */
export class ApiWriteError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
