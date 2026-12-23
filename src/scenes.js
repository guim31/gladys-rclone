// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
// "Start a transfer" starts transfer 1, 2 or 3 of the configuration in the
// background and answers at once with the job id: the end of the job fires
// "A job succeeds" or "A job fails", which a scene follows. A sync, which
// deletes at the destination, is refused unless "Allow sync" is enabled in the
// configuration.
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  async start_transfer(hub, { fields = {} }) {
    const { id, name } = await hub.startTransfer(fields.transfer);
    return { job_id: id, name };
  },
};
