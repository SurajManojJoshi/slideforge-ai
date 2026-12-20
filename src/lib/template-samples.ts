/**
 * Sample slides for the template editor's live preview, taken from the repo's own layout fixtures (src/lib/lab.ts) so the
 * preview shows the same content the template laboratory exercises. Static data: safe to import in client components.
 */
import type { LayoutId, SlideContent } from "@/lib/types";

export type EditorSample = { id: string; label: string; layout: LayoutId; title: string; content: SlideContent };

export const EDITOR_SAMPLES: EditorSample[] = [
  {
    "id": "title",
    "label": "Cover",
    "layout": "title" as LayoutId,
    "title": "Template laboratory",
    "content": {
      "title": "Template laboratory",
      "eyebrow": "Golden fixture",
      "subtitle": "Audience · purpose",
      "body": "25 layouts · all themes",
      "footnote": "Fixture"
    }
  },
  {
    "id": "bullets",
    "label": "Content",
    "layout": "bullets" as LayoutId,
    "title": "Statement with three points",
    "content": {
      "title": "Statement with three points",
      "eyebrow": "Narrative",
      "body": "A thesis paragraph that frames the argument without overloading the slide.",
      "bullets": [
        "First specific point",
        "Second specific point",
        "Third specific point"
      ]
    }
  },
  {
    "id": "chart",
    "label": "Chart",
    "layout": "chart" as LayoutId,
    "title": "Measured adoption",
    "content": {
      "title": "Measured adoption",
      "eyebrow": "Evidence",
      "subtitle": "Values read from the uploaded source.",
      "chart": {
        "type": "bar",
        "origin": "source",
        "data": [
          {
            "label": "Q1",
            "value": 180
          },
          {
            "label": "Q2",
            "value": 240
          },
          {
            "label": "Q3",
            "value": 310
          },
          {
            "label": "Q4",
            "value": 400
          }
        ],
        "caption": "Source: fixture series"
      }
    }
  },
  {
    "id": "table",
    "label": "Table",
    "layout": "table" as LayoutId,
    "title": "Risks and controls",
    "content": {
      "title": "Risks and controls",
      "eyebrow": "Assurance",
      "table": {
        "headers": [
          "Risk",
          "Exposure",
          "Control"
        ],
        "rows": [
          [
            "Capacity",
            "High",
            "Quarterly model"
          ],
          [
            "Cost drift",
            "Medium",
            "Showback"
          ],
          [
            "Dependency",
            "High",
            "Runbooks"
          ]
        ],
        "caption": "Qualitative assessment"
      }
    }
  },
  {
    "id": "diagram",
    "label": "Diagram",
    "layout": "diagram" as LayoutId,
    "title": "Native diagram",
    "content": {
      "title": "Native diagram",
      "eyebrow": "Diagram",
      "diagram": {
        "version": 1,
        "type": "process",
        "title": "Native diagram",
        "nodes": [
          {
            "id": "a",
            "label": "Request",
            "shape": "roundRect",
            "tone": "primary",
            "column": 0,
            "row": 0
          },
          {
            "id": "b",
            "label": "Design review",
            "shape": "roundRect",
            "tone": "surface",
            "column": 1,
            "row": 0
          },
          {
            "id": "c",
            "label": "Provisioning",
            "shape": "roundRect",
            "tone": "surface",
            "column": 2,
            "row": 0
          },
          {
            "id": "d",
            "label": "Operate",
            "shape": "roundRect",
            "tone": "surface",
            "column": 3,
            "row": 0
          }
        ],
        "edges": [
          {
            "id": "e1",
            "from": "a",
            "to": "b",
            "style": "solid"
          },
          {
            "id": "e2",
            "from": "b",
            "to": "c",
            "label": "approved",
            "style": "solid"
          },
          {
            "id": "e3",
            "from": "c",
            "to": "d",
            "style": "solid"
          }
        ]
      },
      "footnote": "Nodes and arrows export as native PowerPoint shapes"
    }
  },
  {
    "id": "quote",
    "label": "Quote",
    "layout": "quote" as LayoutId,
    "title": "Key insight",
    "content": {
      "title": "Key insight",
      "eyebrow": "Insight",
      "quote": {
        "text": "Ownership and evidence decide more than tooling choice.",
        "attribution": "Synthesis"
      },
      "footnote": "No external quotation implied"
    }
  },
  {
    "id": "conclusion",
    "label": "Conclusion",
    "layout": "conclusion" as LayoutId,
    "title": "Decisions and next step",
    "content": {
      "title": "Decisions and next step",
      "eyebrow": "Recommendation",
      "cards": [
        {
          "icon": "1",
          "title": "Decide",
          "body": "Approve the first workstream."
        },
        {
          "icon": "2",
          "title": "Fund",
          "body": "Baseline the measurement framework."
        }
      ],
      "bullets": [
        "Decision requested: mandate the pilot",
        "Next step: 30-day evidence sprint"
      ]
    }
  },
  {
    "id": "cards",
    "label": "Cards",
    "layout": "cards" as LayoutId,
    "title": "Card grid",
    "content": {
      "title": "Card grid",
      "eyebrow": "Pillars",
      "cards": [
        {
          "icon": "01",
          "title": "Own",
          "body": "One accountable owner per outcome.",
          "metric": "Signal one"
        },
        {
          "icon": "02",
          "title": "Measure",
          "body": "Baseline before scaling.",
          "metric": "Signal two"
        },
        {
          "icon": "03",
          "title": "Adapt",
          "body": "Reversible change with evidence.",
          "metric": "Signal three"
        }
      ]
    }
  }
] as EditorSample[];
