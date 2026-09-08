# ACI-0118 R2 vitest evidence

Command:

```
corepack pnpm --filter @ai-clinic/integration exec vitest run src/adapters/asr/asr-batch-transcription-provider.test.ts
```

Working tree: `65f707a89388a2a7befee52eb69dc8322e484236` plus this review-only registration.

```
 RUN  v4.1.10 /workspace/services/integration

 Test Files  1 passed (1)
      Tests  18 passed (18)
 Duration  208ms
 EXIT:0
```

This proves the seam unit suite on this machine. It does not prove network ASR, audio decode, runtime wiring, or D-03.
