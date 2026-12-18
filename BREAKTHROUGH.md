# What would make today's Vigia obsolete?

Three independent role-based reviewers inspected the running product. These are product hypotheses. No actual agency or hospital took part. Each axis is a judgement scored out of five.

| Proposal | Operational value | Originality | Feasibility in 12 months | Defensibility | Sum |
|---|---:|---:|---:|---:|---:|
| Test an offline handoff against a clock | 5 | 4 | 5 | 4 | 18 |
| Clear mutual-aid offers across dispatch desks | 5 | 4 | 3 | 5 | 17 |
| Check bilateral operating permissions for each transfer | 5 | 4 | 2 | 5 | 16 |

**Operations founder.** Two desks each demand eight of the same twelve places. Who gets the last four? A clearinghouse can reserve, release and reconcile places across separate incidents. Both the operations and network reviewers independently saw this gap. It requires verified ownership of an offer, an agreed fairness policy and an authority to settle disputes. Test it later by racing two requests, disconnecting one desk and withdrawing the offer. An offline reservation must never count as confirmed.

**Network founder.** Which clause allows this crew to cross the border? Two countries could permit different parts of a mission. A bilateral rules engine could cite signed clauses and propose a legal handoff point. If one side revokes its permission while a crew is offline, a cached answer can be dangerously wrong. Start only with partner-reviewed agreements in one corridor and an escalation path for conflicts.

**Cyber founder.** Which fallback has actually worked? A timed test produces evidence before a partner network exists. It can fail honestly. A timely reply could still have used the failed primary channel, a copied key or a cooperating colleague. Rehearsals are reported separately. The test only measures whether a message signed by the paired key was returned within the time budget. Any real-world pilot needs independent observers, authenticated devices and agreed controls over data sharing.

## Reproduce the demonstration

1. Run the server. In Cyber choose **Run blackout drill**. Operations opens the current case or a preloaded Rhine exercise. Select D in the Rhine exercise. For a one-device trial use **Rehearse on this device**, choose **Unable to relay**, then **Assign follow-up**. The assigned desk must acknowledge the task in Team.
2. For the recorded test, use **Download offline receiver**. Transfer that HTML file to an exercise device, take it offline and open it in a current browser. No server, network or installation is required on the receiving device. Keep the tab open. The non-exportable Ed25519 private key lives in memory and reloads invalidate pairing.
3. Independently confirm the public key. Paste it on the controller, set a fallback and deadline, start the paired drill and save the challenge. Carry the JSON to the offline browser, open it and choose **Acknowledged**. Return the downloaded JSON to the controller. No patient data belongs here.
4. To reproduce the negative check, change only the result in a copy to “Unable to relay”. Import the copy first. Verification should fail. Import the original. The result appears under Drill, Care, Decision and Team. Compare the count in Care before and after. No acceptance, permission, booking or medical status changes.
5. The controller measures to receipt import. A late response remains late. The portal outage is a scenario assumption. The receiving page can run offline, and the controller needs server connectivity to write a shared case. Only the receiver was taken offline in the recording. The two isolated Chromium contexts ran on one machine with automated file transfer. The recording uses real browser captures with desk labels.
6. In shared cases the server checks the signature and rejects duplicate nonces and repeat receipts. Install the Python cryptography package for shared verification. Local exercises use browser Web Crypto. Local history can be edited, pre-publication times are self-declared and a signature cannot establish who controlled a key or prove independent transport. Do not rely on these records for operational authority.

## Cyber strategy for 2027

Start with regional hospital coordination teams. Sell a recurring continuity exercise with a measurable outcome. An untested handoff is an unanswered question.

* **Fallback independence.** Let participating desks privately declare shared identity, communications and power dependencies. Flag a backup that fails alongside its primary. Require a witness to attest to channel independence.
* **Recovery evidence.** Repeat the same task after a supplier declares recovery. Distinguish restored connectivity from successful delivery of an essential service. Preserve failed attempts in the denominator.
* **Blind partner checks.** Invite partner teams to scheduled exercise windows. Reveal only the minimum challenge at start. Rotate language, shift and fallback. Measure which handoffs repeatedly miss their deadline.
* **Supplier assurance.** Turn procurement promises into repeatable acceptance tests, with agreed scopes and owner sign-off. Keep supplier responses separate from observed outcomes.
* **Confidential benchmarks.** With explicit partner consent, publish aggregate completion rates and p90 round-trip times only for adequately sized groups. Suppress rare combinations and never publish individual facility weaknesses.

The durable asset is a permissioned network of repeat participants and comparable evidence over time. Judge the first pilot by the proportion of previously failed handoffs that pass an independently witnessed retest within 30 days. Track the number of untested sites alongside that figure to prevent cherry-picking. No benchmark or institutional network exists yet.
