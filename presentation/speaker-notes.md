# SwingSight Speaker Notes

Target: 5 minutes. Pace assumed: 150 words per minute.

## Slide 1: Title

Budget: 10 s. Script: 25 words, about 10 s.

**Bryan Susanto** (about 10 s): Hi, we're Bryan, Rexell, and Chris. Our EECS 442 project is SwingSight: getting golf swing information, and ideally carry distance, from a single smartphone video.

## Slide 2: Problem And Motivation

Budget: 30 s. Script: 80 words, about 32 s.

**Bryan Susanto** (about 30 s): Launch monitors measure ball flight with dedicated radar or high-speed cameras, but most golfers practice with only a phone. A swing video already records how the body moves. So our research question is: from one 2D video, can pose estimation find the eight swing events, and can it predict carry distance for golfers it has never seen? Our objectives were to track the golfer, segment the swing, and predict carry, or abstain when the evidence does not support a prediction.

## Slide 3: Related Work And Datasets

Budget: 35 s. Script: 91 words, about 36 s.

**Bryan Susanto** (about 35 s): We build on three pieces of prior work. MediaPipe Pose gives 33 body landmarks per frame, and it found a person in 99.7 percent of GolfDB frames. GolfDB has 1,400 swing clips annotated with eight events; its SwingNet baseline runs a CNN and LSTM on RGB frames. CaddieSet is the only public dataset pairing swing features with launch-monitor carry: 1,757 shots from eight golfers. But it releases only precomputed features, no videos, and no units. Our approach detects events from pose sequences, and tests whether CaddieSet's features transfer to phone video.

## Slide 4: Computer Vision Pipeline

Budget: 45 s. Script: 107 words, about 43 s.

**Rexell Kurniawan** (about 45 s): Here is the pipeline. A video goes into MediaPipe, which tracks the skeleton on every frame. We center the landmarks on the hips, scale by torso length, and smooth them. A bidirectional GRU labels the eight swing events, and we extract joint angles at those events, plus the club, as carry features. The last box is dashed on purpose: carry prediction is disabled, and we will explain why. On the left are real overlays from our app. In the down-the-line view the far arm is hidden, which matters later. The green card is what ships in the app today; the orange card is our offline research pipeline.

## Slide 5: Methodology And Training

Budget: 40 s. Script: 96 words, about 38 s.

**Rexell Kurniawan** (about 40 s): For events, each frame becomes 65 numbers: positions, velocities, and visibility for 13 joints. A two-layer bidirectional GRU classifies every frame, and we decode the most likely ordered event sequence. We compare against our app's wrist heuristic and the published SwingNet weights, on GolfDB's official splits plus folds that hold out whole players. For carry, we train linear regression, random forest, and XGBoost against global-mean and per-club-mean baselines. Every fold holds out an entire golfer, preprocessing is fit only on training folds, and the two camera views are never pooled because 803 shots appear in both.

## Slide 6: Experimental Results

Budget: 50 s. Script: 113 words, about 45 s.

**Chris Chen** (about 50 s): On swing events, our pose model reaches 0.776 PCE on split one, versus 0.715 for SwingNet, and our evaluation reproduces SwingNet's published number exactly. It is strongest from the top through follow-through and, like SwingNet, struggles with address and finish, whose labels are least precise. With whole players held out it still scores 0.746 to 0.770. Our app's simple heuristic finds a swing in only 38 percent of clips. Carry is a different story. In the scatter, predictions cluster around each club's typical distance. With golfers held out, the best face-on model is slightly worse than predicting the club average, and the best down-the-line model improves on it by only about 1.4 units.

## Slide 7: Ablation Study And Limitations

Budget: 45 s. Script: 91 words, about 36 s.

**Chris Chen** (about 45 s): The ablation shows why. Club alone is within half a unit of the best face-on feature set. The MediaPipe-reproducible angles are best with club, but worst without it. Smoothing the landmarks made no meaningful difference for event detection, and golfer leakage matters: random shot splits report almost 40 percent lower error. Our limitations: CaddieSet's features come from a different pose model with unpublished equations, and only five of nine face-on angles match ours. Down-the-line video hides joints. We have eight golfers and undocumented units. So, unlike our proposal, carry stays disabled.

## Slide 8: Demo And Conclusion

Budget: 45 s. Script: 100 words, about 40 s.

**Rexell Kurniawan** (about 20 s): Here is the app on a face-on GolfDB clip: the tracked skeleton during playback, heuristic phase times, tempo, and other 2D measurements. The carry card honestly reports that no estimate is available. This clip is slow motion, so its tempo is not real time.

**Bryan Susanto** (about 25 s): To conclude: pose sequences detect swing events better than RGB SwingNet, even for unseen golfers. But public data cannot yet support camera-only carry: pose barely beats the club average, and CaddieSet's features do not transfer. Next, we would collect paired phone video with launch-monitor carry, and bring a learned event detector into the app. Thank you.

## Speaking Split

| Speaker | Approximate Time |
| --- | --- |
| Bryan Susanto | 100 s |
| Rexell Kurniawan | 105 s |
| Chris Chen | 95 s |

Total budget: 300 s. Total script: 703 words, about 281 s.
