# Third-party notices

Atlas Incident Commander is MIT licensed, Copyright (c) 2026 Joshua Laliberte. See [LICENSE](LICENSE).

The payout safeguards adapt code and logic from the MIT-licensed projects below. Each copyright notice and the MIT license are reproduced in full. Adaptation is limited to code. Purser's Inter font (OFL-1.1), Lucide icons (ISC), code of conduct (CC-BY-SA-4.0), and brand logos were not copied.

Treza AI (https://github.com/riajha-usc/treza-ai) is all rights reserved. Warrant (https://github.com/jeranaias/warrant) has no license. Both were design references only. None of their code, text, or assets are included.

## Quartermaster

Copyright (c) 2026 Godswill Idolor

Adapted into `server/src/approvals/canonical.ts` and the live recheck in `server/src/approvals/terms.ts` from:

- https://github.com/big14way/quartermaster `packages/core/src/canonical.ts`
- https://github.com/big14way/quartermaster `packages/policy/src/approval.ts`

```
MIT License

Copyright (c) 2026 Godswill Idolor

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Tessera

Copyright (c) 2026 AXRoux

Adapted into `server/src/approvals/terms.ts` and `server/src/audit/certificate.ts` from:

- https://github.com/AXRoux/tessera `src/canonical.ts`
- https://github.com/AXRoux/tessera `src/approval/approval.ts`
- https://github.com/AXRoux/tessera `src/closer/certificate.ts`
- https://github.com/AXRoux/tessera `src/closer/signing.ts`

The closure certificate's fee and reversal lists are empty because Atlas does not book those effects. The HMAC covers Atlas fields, not Tessera's wallet, card, or conversion schema.

```
MIT License

Copyright (c) 2026 AXRoux

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Horos

Copyright (c) 2026 cassxbt

Adapted into `server/src/approvals/terms.ts` (`APPROVAL_STALE`), `server/src/safety/quarantine.ts` (bank-detail patterns that hold on their own), and `server/src/policy/payeeHold.ts` (untrusted text can add a hold and cannot release one) from:

- https://github.com/Cassxbt/horos `src/email.ts`
- https://github.com/Cassxbt/horos `src/policy.ts`
- https://github.com/Cassxbt/horos `src/authorize.ts`

```
MIT License

Copyright (c) 2026 cassxbt

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Purser

Copyright (c) 2026 Max Geurtsen

Adapted into `server/src/approvals/fourEyes.ts` (two people above a threshold), `server/src/policy/payeeHold.ts` (a bank-detail change waits for confirmation on a contact already on file), `server/src/policy/emergencyStop.ts` (ask again immediately before the provider create), and `server/src/safety/quarantine.ts` (typed fields and an opaque handle for the planner) from:

- https://github.com/agamemnon-coder/x402-business-agents `src/policy/fourEyes.ts`
- https://github.com/agamemnon-coder/x402-business-agents `src/policy/payeeChange.ts`
- https://github.com/agamemnon-coder/x402-business-agents `src/policy/emergencyStop.ts`
- https://github.com/agamemnon-coder/x402-business-agents `src/agentSeparation/quarantine.ts`

Not copied: the Inter font, Lucide icons, `CODE_OF_CONDUCT.md`, brand logos, or any other non-code asset.

```
MIT License

Copyright (c) 2026 Max Geurtsen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## VENTHORA

Copyright (c) 2026 VENTHORA contributors

Ported from Python into `server/src/approvals/fourEyes.ts` and the person key in `server/src/approvals/identity.ts` from:

- https://github.com/syehsyoh-dokling/VENTHORA `src/venthora/proofcore/approvals.py`

The port keeps the last-matching-tier rule, the refusal of the requester, and the rule that one person counts once. Atlas has a single operator role, so the role gate accepts `operator` only.

```
MIT License

Copyright (c) 2026 VENTHORA contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Reckon

Copyright (c) 2026 Benjamin Horne

https://github.com/BuilderBenv1/RECKON is MIT licensed. No Reckon source is compiled into this change. It is listed because the integration notes named it as reusable and this file is the attribution record for that review.

```
MIT License

Copyright (c) 2026 Benjamin Horne

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
