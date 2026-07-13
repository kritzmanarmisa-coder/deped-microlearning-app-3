import {
  AlignmentType,
  BorderStyle,
  convertInchesToTwip,
  Document,
  Header,
  Packer,
  Paragraph,
  SectionType,
  ShadingType,
  SimpleField,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';

const COLORS = {
  navy: '0F2F79',
  blue: '163FA8',
  green: '166534',
  text: '111827',
  muted: '4B5563',
  lightBlue: 'DCEAFB',
  lightGray: 'F8FAFC',
  border: '9CA3AF',
  softBorder: 'CBD5E1',
  white: 'FFFFFF',
};

const PAGE_WIDTH = convertInchesToTwip(8.5);
const PAGE_HEIGHT = convertInchesToTwip(11);
const MARGIN_TOP = convertInchesToTwip(0.72);
const MARGIN_RIGHT = convertInchesToTwip(0.65);
const MARGIN_BOTTOM = convertInchesToTwip(0.68);
const MARGIN_LEFT = convertInchesToTwip(0.65);
const HEADER_MARGIN = convertInchesToTwip(0.28);
const FOOTER_MARGIN = convertInchesToTwip(0.3);
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;
const FEEDBACK_LABEL_WIDTH = Math.round(CONTENT_WIDTH * 0.31);
const FEEDBACK_VALUE_WIDTH = CONTENT_WIDTH - FEEDBACK_LABEL_WIDTH;

const thinBorder = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: COLORS.border,
};

const softBorder = {
  style: BorderStyle.SINGLE,
  size: 3,
  color: COLORS.softBorder,
};

const noBorder = {
  style: BorderStyle.NONE,
  size: 0,
  color: COLORS.white,
};

export type ClassResultFeedback = {
  overallPerformance: string;
  demonstratedStrengths: string[];
  skillsNeedingImprovement: string[];
  commonMisconceptions: string[];
  recommendedEnrichment: string[];
  suggestedTeacherIntervention: string;
};

export type ClassResultLearner = {
  lrn: string;
  learnerName: string;
  numberOfTakes: number;
  rating: string;
  remarks: string;
  hasConversation: boolean;
  performanceFeedback?: ClassResultFeedback;
};

export type ClassResultDocxInput = {
  section: string;
  topic: string;
  schoolYear: string;
  dateCreated: string;
  learners: ClassResultLearner[];
};

function sectionHeader() {
  return new Header({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { after: 0 },
        children: [
          new TextRun({ text: 'Page ', font: 'Arial', size: 18, color: COLORS.muted }),
          new SimpleField('PAGE', '1'),
          new TextRun({ text: ' out of ', font: 'Arial', size: 18, color: COLORS.muted }),
          new SimpleField('SECTIONPAGES', '1'),
        ],
      }),
    ],
  });
}

function sectionLabel(text: string) {
  return new Paragraph({
    spacing: { after: 80 },
    children: [
      new TextRun({
        text: text.toUpperCase(),
        font: 'Arial',
        size: 18,
        bold: true,
        color: COLORS.green,
        characterSpacing: 14,
      }),
    ],
  });
}

function documentTitle(text: string) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 220 },
    children: [
      new TextRun({
        text,
        font: 'Arial',
        size: 40,
        bold: true,
        color: COLORS.navy,
      }),
    ],
  });
}

function feedbackDocumentTitle(text: string) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 220 },
    children: [
      new TextRun({
        text,
        font: 'Times New Roman',
        size: 40,
        bold: false,
        color: COLORS.navy,
      }),
    ],
  });
}

function labelValueParagraph(label: string, value: string) {
  return new Paragraph({
    spacing: { after: 35 },
    children: [
      new TextRun({ text: `${label}: `, font: 'Arial', size: 19, bold: true, color: COLORS.text }),
      new TextRun({ text: value, font: 'Arial', size: 19, color: COLORS.text }),
    ],
  });
}

function classInformationTable(input: ClassResultDocxInput) {
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    borders: {
      top: thinBorder,
      bottom: thinBorder,
      left: thinBorder,
      right: thinBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: CONTENT_WIDTH, type: WidthType.DXA },
            shading: { fill: COLORS.lightGray, type: ShadingType.CLEAR },
            margins: { top: 120, bottom: 120, left: 150, right: 150 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                spacing: { after: 80 },
                children: [
                  new TextRun({ text: 'Class Information', font: 'Arial', size: 22, bold: true, color: COLORS.blue }),
                ],
              }),
              labelValueParagraph('School Year', input.schoolYear),
              labelValueParagraph('Section', input.section),
              labelValueParagraph('Topic', input.topic),
              labelValueParagraph('Date Created', input.dateCreated),
            ],
          }),
        ],
      }),
    ],
  });
}

function textParagraph(text: string, options?: { bold?: boolean; color?: string; alignment?: (typeof AlignmentType)[keyof typeof AlignmentType]; keepNext?: boolean; size?: number }) {
  return new Paragraph({
    alignment: options?.alignment,
    keepNext: options?.keepNext,
    spacing: { after: 0 },
    children: [
      new TextRun({
        text,
        font: 'Arial',
        size: options?.size ?? 17,
        bold: options?.bold,
        color: options?.color ?? COLORS.text,
      }),
    ],
  });
}

function summaryTable(input: ClassResultDocxInput) {
  const widths = [1750, 1400, 1200, 1500, 1100, CONTENT_WIDTH - 6950];
  const headers = ["LRN", "Learners' Name", 'Number of Takes', 'Rating', 'Remarks', 'Conversation Record'];

  const headerRow = new TableRow({
    cantSplit: true,
    children: headers.map((header, index) => new TableCell({
      width: { size: widths[index], type: WidthType.DXA },
      shading: { fill: COLORS.lightBlue, type: ShadingType.CLEAR },
      margins: { top: 110, bottom: 110, left: 90, right: 90 },
      verticalAlign: VerticalAlign.CENTER,
      children: [textParagraph(header, { bold: true, color: COLORS.navy, size: 17 })],
    })),
  });

  const dataRows = input.learners.length
    ? input.learners.map((learner) => new TableRow({
      cantSplit: true,
      children: [
        learner.lrn,
        learner.learnerName,
        String(learner.numberOfTakes),
        learner.rating,
        learner.remarks,
        learner.hasConversation ? 'Conversation available for separate download' : 'No conversation recorded',
      ].map((value, index) => new TableCell({
        width: { size: widths[index], type: WidthType.DXA },
        margins: { top: 100, bottom: 100, left: 90, right: 90 },
        verticalAlign: VerticalAlign.CENTER,
        children: [textParagraph(value, { size: 17 })],
      })),
    }))
    : [new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          columnSpan: 6,
          margins: { top: 100, bottom: 100, left: 90, right: 90 },
          children: [textParagraph('No learners assigned.', { size: 17 })],
        }),
      ],
    })];

  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: {
      top: thinBorder,
      bottom: thinBorder,
      left: thinBorder,
      right: thinBorder,
      insideHorizontal: thinBorder,
      insideVertical: thinBorder,
    },
    rows: [headerRow, ...dataRows],
  });
}

function feedbackIntroTable() {
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    borders: {
      top: noBorder,
      bottom: thinBorder,
      left: thinBorder,
      right: thinBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: CONTENT_WIDTH, type: WidthType.DXA },
            margins: { top: 80, bottom: 130, left: 90, right: 90 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 0 },
                children: [
                  new TextRun({
                    text: "AI-generated instructional comments are based on each learner's completed assessment records and recorded skill gaps. The feedback is intended to help teachers plan appropriate enrichment, remediation, and follow-up support while applying professional judgment.",
                    font: 'Arial',
                    size: 20,
                    color: COLORS.text,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function feedbackValueParagraphs(values: string[], fallback: string, keepNext: boolean) {
  const usable = values.filter((value) => value.trim().length > 0);
  if (!usable.length) return [textParagraph(fallback, { size: 18, keepNext })];
  return usable.map((value, index) => new Paragraph({
    keepNext: keepNext || index < usable.length - 1,
    spacing: { after: index < usable.length - 1 ? 25 : 0 },
    children: [
      new TextRun({ text: `• ${value}`, font: 'Arial', size: 18, color: COLORS.text }),
    ],
  }));
}

function feedbackRow(label: string, paragraphs: Paragraph[], isLast: boolean) {
  const keepNext = !isLast;
  const labelParagraph = new Paragraph({
    keepNext,
    spacing: { after: 0 },
    children: [
      new TextRun({ text: label, font: 'Arial', size: 18, bold: true, color: COLORS.navy }),
    ],
  });

  const valueParagraphs = paragraphs.map((paragraph, index) => {
    if (index === paragraphs.length - 1 && !keepNext) return paragraph;
    return paragraph;
  });

  return new TableRow({
    cantSplit: true,
    children: [
      new TableCell({
        width: { size: FEEDBACK_LABEL_WIDTH, type: WidthType.DXA },
        shading: { fill: COLORS.lightGray, type: ShadingType.CLEAR },
        margins: { top: 95, bottom: 95, left: 110, right: 110 },
        verticalAlign: VerticalAlign.CENTER,
        children: [labelParagraph],
      }),
      new TableCell({
        width: { size: FEEDBACK_VALUE_WIDTH, type: WidthType.DXA },
        margins: { top: 95, bottom: 95, left: 110, right: 110 },
        verticalAlign: VerticalAlign.CENTER,
        children: valueParagraphs,
      }),
    ],
  });
}

function feedbackTable(learner: ClassResultLearner) {
  const rows: Array<{ label: string; paragraphs: Paragraph[] }> = [
    { label: 'Learner', paragraphs: [textParagraph(learner.learnerName, { size: 18, keepNext: true })] },
    { label: 'LRN/Gmail', paragraphs: [textParagraph(learner.lrn, { size: 18, keepNext: true })] },
    { label: 'Rating', paragraphs: [textParagraph(learner.rating, { size: 18, keepNext: true })] },
    { label: 'Remarks', paragraphs: [textParagraph(learner.remarks, { size: 18, keepNext: true })] },
  ];

  if (learner.performanceFeedback) {
    const feedback = learner.performanceFeedback;
    rows.push(
      { label: 'Overall Performance', paragraphs: [textParagraph(feedback.overallPerformance, { size: 18, keepNext: true })] },
      { label: 'Demonstrated Strengths', paragraphs: feedbackValueParagraphs(feedback.demonstratedStrengths, 'No specific strengths recorded yet.', true) },
      { label: 'Skills Needing Improvement', paragraphs: feedbackValueParagraphs(feedback.skillsNeedingImprovement, 'No priority skill gaps recorded.', true) },
      { label: 'Common Misconceptions', paragraphs: feedbackValueParagraphs(feedback.commonMisconceptions, 'No misconception pattern recorded.', true) },
      { label: 'Recommended Enrichment/Remediation', paragraphs: feedbackValueParagraphs(feedback.recommendedEnrichment, 'Continue with teacher-guided practice aligned with the competency.', true) },
      { label: 'Suggested Teacher Intervention', paragraphs: [textParagraph(feedback.suggestedTeacherIntervention, { size: 18 })] },
    );
  } else {
    rows.push({
      label: 'Performance Feedback Status',
      paragraphs: [textParagraph('No AI-generated performance feedback is available yet. Feedback will be generated after the learner completes an assessment.', { size: 18 })],
    });
  }

  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: [FEEDBACK_LABEL_WIDTH, FEEDBACK_VALUE_WIDTH],
    layout: TableLayoutType.FIXED,
    borders: {
      top: softBorder,
      bottom: softBorder,
      left: softBorder,
      right: softBorder,
      insideHorizontal: softBorder,
      insideVertical: softBorder,
    },
    rows: rows.map((row, index) => feedbackRow(row.label, row.paragraphs, index === rows.length - 1)),
  });
}

function spacer(height = 160) {
  return new Paragraph({ spacing: { after: height }, children: [] });
}

export function buildClassResultDocx(input: ClassResultDocxInput) {
  const commonPage = {
    size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
    margin: {
      top: MARGIN_TOP,
      right: MARGIN_RIGHT,
      bottom: MARGIN_BOTTOM,
      left: MARGIN_LEFT,
      header: HEADER_MARGIN,
      footer: FOOTER_MARGIN,
    },
    pageNumbers: { start: 1 },
  };

  const feedbackChildren = input.learners.length
    ? input.learners.flatMap((learner, index) => [
      ...(index > 0 ? [spacer(180)] : [spacer(160)]),
      feedbackTable(learner),
    ])
    : [spacer(160), textParagraph('No learner feedback is available yet.', { size: 18 })];

  return new Document({
    features: { updateFields: true },
    creator: 'Buluhaton AI',
    title: `${input.section} Class Result`,
    description: 'Buluhaton AI class summary and teacher support report.',
    styles: {
      default: {
        document: {
          run: { font: 'Arial', size: 21, color: COLORS.text },
          paragraph: { spacing: { after: 0, line: 276 } },
        },
      },
    },
    sections: [
      {
        headers: { default: sectionHeader() },
        properties: { page: commonPage },
        children: [
          sectionLabel('Class Summary Report'),
          documentTitle('Buluhaton AI Class Result'),
          classInformationTable(input),
          spacer(130),
          sectionLabel('Learner Performance Summary'),
          summaryTable(input),
        ],
      },
      {
        headers: { default: sectionHeader() },
        properties: {
          type: SectionType.NEXT_PAGE,
          page: commonPage,
        },
        children: [
          sectionLabel('Teacher Support Report'),
          feedbackDocumentTitle('Individual Performance Feedback'),
          feedbackIntroTable(),
          ...feedbackChildren,
        ],
      },
    ],
  });
}

export async function downloadClassResultDocx(input: ClassResultDocxInput, filename: string) {
  const document = buildClassResultDocx(input);
  const blob = await Packer.toBlob(document);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.docx') ? filename : `${filename}.docx`;
  window.document.body.appendChild(link);
  link.click();
  window.document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
