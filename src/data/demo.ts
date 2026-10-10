// Deliberately static. This module must not receive or derive content from session data.
export const fictionalExample = {
  name: 'Alex · fictional adult',
  context: 'A routine blood test, brought to a general health check.',
  test: 'Hemoglobin (Hb)',
  value: '13.5',
  unit: 'g/dL',
  range: '12.0–16.0 g/dL',
  explanation: 'Hemoglobin is a protein in red blood cells that carries oxygen around the body. This fictional value falls within the example laboratory’s printed range.',
  uncertainty: 'A value within a reference range does not, by itself, confirm good health. Reference ranges vary between laboratories and people. A clinician considers symptoms, medical history, and other results together.',
  nextStep: 'In this fictional scenario, Alex brings the full report and a list of questions to a clinician. This sample does not decide whether your own situation can wait or needs urgent care.',
  specialty: 'General practice / primary care',
  specialtyBody: 'For this example, a primary care clinician is the starting point for discussing the whole report and deciding whether a specialist is needed. No specialty has been selected for you.',
  questions: [
    'How does this result fit with the rest of the report?',
    'Does the person’s medical history change its meaning?',
    'Is any follow-up needed, and when should it happen?',
  ],
} as const

export const fictionalSummary = `DOCT AI — FICTIONAL CONSULTATION SUMMARY
Demo — sample results | English-only

This is a fixed fictional example. It is not a medical record, diagnosis,
prescription, or assessment of the person using this app.
No entered details, uploaded files, or captured photos were analysed or included.

FICTIONAL PERSON
Alex, an adult attending a general health check.
Context: a routine blood test.

SAMPLE REPORT EXPLANATION
Hemoglobin (Hb): 13.5 g/dL.
Fictional laboratory reference range: 12.0–16.0 g/dL.
Hemoglobin carries oxygen in red blood cells. The fictional value falls within
this example range. This is not a conclusion about anyone's health.

UNCERTAINTY
Reference ranges vary. One result cannot establish a diagnosis or rule out a
condition. Symptoms, medical history, and other results need clinical context.

EXAMPLE NEXT STEP AND SPECIALTY
Alex brings the complete report to a primary care clinician to discuss it.
The clinician decides whether any follow-up or specialist input is appropriate.
This sample does not assess urgency for the app user.

QUESTIONS FOR THE FICTIONAL CONSULTATION
- How does this result fit with the rest of the report?
- Does medical history change its meaning?
- Is any follow-up needed, and when should it happen?

SOURCES PLACEHOLDER
Personalised, verified references are not implemented.
General educational background only: MedlinePlus, Hemoglobin Test
https://medlineplus.gov/lab-tests/hemoglobin-test/
This reference does not validate the fictional numbers or any user input.

AI guidance may contain errors. A qualified clinician confirms diagnosis.
`
