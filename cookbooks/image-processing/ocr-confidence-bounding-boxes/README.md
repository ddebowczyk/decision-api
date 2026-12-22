# OCR Confidence and Bounding Boxes

Recreates [TypeSafe OCR Confidence and Bounding Boxes](https://docs.typesafe.ai/cookbooks/ocr_confidence_bounding_boxes) using `@decisions/api` and Effect TS 4.1.7.

## Pattern
- Uses `Q.box` + `Q.boolean` on the full invoice image to locate the OCR value and score it, then verifies a cropped region around the box and flags disagreements for review.

## Run
```sh
just cookbook image-processing/ocr-confidence-bounding-boxes
just cookbook image-processing/ocr-confidence-bounding-boxes --live
```
