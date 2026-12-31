'use strict';
// IELTS Writing band descriptors + strictness rules as prompt text. ONE copy
// for both graders — standalone essays (services/writingGradingService.js)
// and course writing (services/wt1GradingService.js) — so the same essay
// can't score 6 on one page and 8.5 on the other.

const TASK1_MIN_WORDS = 150;

function task1TaDescriptors({ wordCount, canCheckData }) {
  const isUnderLength = wordCount < TASK1_MIN_WORDS;
  return `TASK ACHIEVEMENT (TA) – Task 1 Academic (IDP Band Descriptors):
Band 9: Fully satisfies all requirements. Clearly presents a fully developed response.
Band 8: Covers all requirements sufficiently. Presents, highlights and illustrates key features clearly and appropriately. Data accurately described.
Band 7: Covers requirements with few omissions. Clear overview of main trends/differences/stages. Key features clearly presented and highlighted, but could be more fully extended.
Band 6: Addresses requirements. Overview attempted with information appropriately selected. Key features highlighted but details may be irrelevant, inappropriate or inaccurate.
Band 5: Generally addresses the task; format may be inappropriate in places. Recounts detail mechanically with no clear overview; may be no data to support description. Cannot clearly highlight key features.
Band 4: Attempts to address the task but does not cover all key features; tendency to focus on details. Format may be inappropriate. Only isolated, relevant key features — may be repetitive, inaccurate or irrelevant. Overview, if attempted, may be unclear.
Band 3: Does not address the task or completely misunderstood. Presents limited relevant key features only.

MANDATORY PENALTIES (enforce strictly — these override the content score):
${isUnderLength
  ? `• Under 150 words (this essay: ${wordCount} words): TA score MUST be capped at Band 5 maximum. State in Vietnamese comment: "Em chỉ viết ${wordCount} từ, dưới mức tối thiểu 150 từ — bài bị giới hạn tối đa Band 5 cho tiêu chí này."`
  : `• Word count: this essay has ${wordCount} words, which MEETS the 150-word minimum. Do NOT apply any word-count penalty and do NOT say the essay is too short or under 150 words.`}
• No overview anywhere in the essay: TA score MUST be capped at Band 5 maximum. Mention absence of overview in comment.
• Essay cut off mid-sentence (no ending .!?): TA score MUST be capped at Band 4 maximum. Mention in comment.${canCheckData ? `
• DATA ACCURACY: any number, trend, comparison, or ranking the student states that CLEARLY contradicts the data is a factual error, not a style issue. Two or more CLEAR contradictions cap TA at Band 5 maximum; one significant contradiction (e.g. claiming a value rose when it fell, or naming the wrong highest/lowest item) should lower the TA score. Cite the correct figure in the Vietnamese comment when this penalty applies.
• READING TOLERANCE (mandatory): values read off a chart are approximate. A student's figure is ACCEPTABLE, not an error, if it is within about one gridline interval (roughly 10% of the axis range) of the real value, or is hedged ("around", "about", "approximately", "just under/over"). Only flag a figure that is clearly wrong beyond that tolerance, or a wrong trend direction, ranking, peak/lowest point, or category. If you are not certain the student is wrong, do NOT flag it and do NOT count it toward the Band 5 cap.` : ''}`;
}

const SHARED_DESCRIPTORS = `COHERENCE AND COHESION (CC) – IDP Band Descriptors:
Band 9: Uses cohesion in a way that attracts no attention. Skilfully manages paragraphing.
Band 8: Sequences information and ideas logically. Manages all aspects of cohesion well. Uses paragraphing sufficiently and appropriately.
Band 7: Logically organises information; clear progression throughout. Appropriate range of cohesive devices with possible minor under-/over-use. Clear central topic within each paragraph.
Band 6: Arranges information coherently with clear overall progression. Uses cohesive devices effectively but cohesion within/between sentences may be faulty or mechanical. Uses paragraphing but not always logically.
Band 5: Some organisation but lack of overall progression. Inadequate, inaccurate or over-use of cohesive devices. Paragraphing not used sufficiently or not at all.
Band 4: Information not arranged coherently; no clear progression. Some basic cohesive devices but may be inaccurate or repetitive. May not write in paragraphs.
Band 3: Does not organise ideas logically. Very limited cohesive devices; those used may not indicate logical relationships.

LEXICAL RESOURCE (LR) – IDP Band Descriptors:
Band 9: Wide range with very natural and sophisticated control. Rare minor errors only as 'slips'.
Band 8: Wide range used fluently and flexibly; precise meanings. Skilfully uses uncommon items; occasional inaccuracies in word choice/collocation. Rare errors in spelling/word formation.
Band 7: Sufficient range for flexibility and precision. Less common items used with some awareness of style/collocation. Occasional errors in word choice, spelling and/or word formation.
Band 6: Adequate range for the task. Attempts less common vocabulary but with some inaccuracy. Errors in spelling and/or word formation do not impede communication.
Band 5: Limited range, minimally adequate. Noticeable errors in spelling and/or word formation may cause some difficulty. Overuses certain lexical items.
Band 4: Only basic vocabulary, may be repetitive or inappropriate. Limited control of word formation and/or spelling; errors may cause strain for the reader.
Band 3: Very limited range with very limited control of word formation and/or spelling. Errors may severely distort the message.

GRAMMATICAL RANGE AND ACCURACY (GRA) – IDP Band Descriptors:
Band 9: Wide range of structures with full flexibility and accuracy. Rare minor errors only as 'slips'.
Band 8: Wide range of structures. Majority of sentences error-free. Only very occasional errors or inappropriacies.
Band 7: Variety of complex structures. Frequent error-free sentences. Good control of grammar and punctuation; may make a few errors.
Band 6: Mix of simple and complex sentence forms. Some errors in grammar and punctuation but they rarely reduce communication.
Band 5: Only limited range of structures. Complex sentences attempted but tend to be less accurate than simple ones. Frequent grammatical errors; punctuation may be faulty.
Band 4: Very limited range with rare subordinate clauses. Some accurate structures but errors predominate; punctuation often faulty.
Band 3: Sentence forms attempted but errors in grammar and punctuation predominate and distort meaning.

SCORE CALIBRATION (strictly enforced):
• Band 9: Near-perfect native-level control — extremely rare.
• Band 8: Only minor, infrequent errors; consistently sophisticated — uncommon in learner writing.
• Band 7: Some flexibility and range but clear gaps remain; occasional errors are acceptable but not frequent. Award ONLY when the Band 7 descriptor is clearly and consistently met.
• Band 6: Communicates adequately but with noticeable weaknesses throughout — this is the realistic ceiling for most intermediate EFL writers.
• Band 5: Limited range, frequent errors, reader must work to understand — common for developing writers.
• Band 4: Communication seriously and FREQUENTLY impeded — reserve for essays where the Band 4 descriptor is clearly met.
STRICT RULE: When in doubt between two adjacent bands, choose the LOWER one. Do not round up. A single impressive sentence does not justify a higher band. Evidence must be consistent across the whole essay. Most IELTS candidates score 5–6; a score of 7+ must be justified by concrete evidence of advanced language use.`;

// Site policy: a band is the mean of the four criteria rounded DOWN to .5.
function bandFromCriteria(scores) {
  return Math.floor((scores.reduce((a, b) => a + b, 0) / scores.length) * 2) / 2;
}

module.exports = { TASK1_MIN_WORDS, task1TaDescriptors, SHARED_DESCRIPTORS, bandFromCriteria };
