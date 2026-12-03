# Prompt: Final Project Presentation

Date: 2026-12-03. Tool: Claude Code (model `claude-opus-5-5`). Preserved verbatim for academic
disclosure. See [presentation/ai-usage.md](../../presentation/ai-usage.md) for what was produced.

---

# SwingSight: EECS 442 Final Project Presentation

Create a complete PowerPoint presentation for our EECS 442 Computer Vision final project using the existing SwingSight repository at `E:\Projects\swingsight`.

## Project information

- Project: SwingSight: Camera-Only Golf Launch Monitor
- University: University of Michigan
- Course: EECS 442 Computer Vision, Fall 2026
- Team members: Bryan Susanto, Rexell Kurniawan, Chris Chen
- Presentation duration: 5 minutes
- Submission deadline: December 6, 2026

## Grading rubric

- Motivation and problem formulation: 20%
- Format and clarity: 40%
- Completeness and experimentation: 40%

Prioritize scientific rigor, experimental evidence, justified design decisions, and meaningful conclusions over commercial product features.

## Step 1: Review the project

Inspect the entire repository, training scripts, dataset documentation, saved models, evaluation results, and generated experimental artifacts.

Understand what has actually been implemented, trained, and tested.

If any necessary experiments have not been completed, execute them before creating the presentation, where feasible.

## Step 2: Create the presentation

Use approximately eight slides:

### Slide 1: Title (10 seconds)
- Project title
- Team members
- Course information

### Slide 2: Problem and Motivation (30 seconds)
- Limitations of traditional golf launch monitors
- Motivation for camera-only golf swing analysis
- Research question and project objectives

### Slide 3: Related Work and Datasets (35 seconds)
- MediaPipe Pose
- GolfDB
- CaddieSet, if used
- Dataset sizes, annotations, and limitations
- How our approach relates to existing research

### Slide 4: Computer Vision Pipeline (45 seconds)
- Create a clear architecture diagram
- Video input
- Skeletal tracking
- Swing phase detection
- Feature extraction
- Carry-distance prediction
- Include actual skeletal tracking visualizations from the application

### Slide 5: Methodology and Training (40 seconds)
- Feature extraction methodology
- Models implemented
- Baseline selection
- Training and testing methodology
- Evaluation metrics
- Data leakage prevention

### Slide 6: Experimental Results (50 seconds)
- Actual model comparison results
- MAE, RMSE, and R², where applicable
- Predicted versus actual carry-distance visualization
- Explain the findings and their significance

### Slide 7: Ablation Study and Limitations (45 seconds)
- Compare different feature combinations
- Explain which features contribute most
- Discuss tracking failures, dataset limitations, camera angles, and generalization
- Explain any deviations from the original proposal

### Slide 8: Demo and Conclusion (45 seconds)
- Show actual SwingSight application screenshots or a short demonstration
- Summarize the main findings
- Discuss future improvements
- Include the GitHub repository link

## Step 3: Presentation design

- Use a clean, modern academic design.
- Use a 16:9 aspect ratio.
- Avoid excessive text.
- Prioritize diagrams, charts, tables, and actual application screenshots.
- Maintain consistent typography and colors.
- Use readable font sizes.
- Avoid unnecessary animations and decorative elements.
- Include citations for datasets, pretrained models, and related research.

## Step 4: Presentation preparation

- Divide speaking responsibilities approximately equally among the three members.
- Provide natural speaking notes for each slide.
- Ensure the entire presentation fits within five minutes.
- Ensure all figures and experimental results are readable.

## Step 5: Deliverables

Generate and save:

- `presentation/SwingSight.pptx`
- `presentation/SwingSight.pdf`
- `presentation/speaker-notes.md`
- `presentation/references.md`
- `presentation/ai-usage.md`

Use Python or another suitable presentation-generation library. Render and inspect every slide to verify that nothing overlaps, gets cropped, or becomes unreadable.

## Important constraints

- Never fabricate experimental results, dataset statistics, or model performance.
- Only present features that have actually been implemented.
- Clearly distinguish completed work from future work.
- If carry prediction cannot be validated, explain why and present the completed pose-tracking experiments instead.
- Document all AI-assisted work for academic disclosure.
- Do not generate the academic final report.

Do not stop after creating an outline. Execute the necessary scripts, generate the presentation files, and verify the final output.
