import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls

def create_report():
    doc = docx.Document()

    # Set page margins (0.75 in for a clean 2-page fit)
    for section in doc.sections:
        section.top_margin = Inches(0.75)
        section.bottom_margin = Inches(0.75)
        section.left_margin = Inches(0.75)
        section.right_margin = Inches(0.75)

    # Theme colors
    COLOR_PRIMARY = RGBColor(27, 77, 53)    # Forest Green
    COLOR_DARK = RGBColor(45, 55, 72)       # Charcoal text
    COLOR_MUTED = RGBColor(100, 116, 139)   # Slate gray

    # Normal Style
    normal = doc.styles['Normal']
    normal.font.name = 'Calibri'
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = COLOR_DARK

    # Header / Title Block
    title = doc.add_paragraph()
    title.paragraph_format.space_before = Pt(0)
    title.paragraph_format.space_after = Pt(2)
    run_t = title.add_run('DukaanSaathi — Setup & Execution Report')
    run_t.font.size = Pt(18)
    run_t.font.bold = True
    run_t.font.color.rgb = COLOR_PRIMARY

    sub = doc.add_paragraph()
    sub.paragraph_format.space_before = Pt(0)
    sub.paragraph_format.space_after = Pt(12)
    run_s = sub.add_run('Plain-language summary of completed setup tasks, health checks, and next steps')
    run_s.font.size = Pt(10)
    run_s.font.italic = True
    run_s.font.color.rgb = COLOR_MUTED

    # Helper functions
    def add_section_heading(text):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(11)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.keep_with_next = True
        r = p.add_run(text)
        r.font.size = Pt(12)
        r.font.bold = True
        r.font.color.rgb = COLOR_PRIMARY
        return p

    def add_bullet(bold_prefix, text):
        p = doc.add_paragraph(style='List Bullet')
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = 1.15
        r_b = p.add_run(bold_prefix + ': ')
        r_b.bold = True
        r_b.font.color.rgb = COLOR_DARK
        r_t = p.add_run(text)
        r_t.font.color.rgb = COLOR_DARK
        return p

    # Section 1: Executive Summary
    add_section_heading('1. Overview')
    p1 = doc.add_paragraph()
    p1.paragraph_format.space_before = Pt(0)
    p1.paragraph_format.space_after = Pt(6)
    p1.paragraph_format.line_spacing = 1.15
    p1.add_run(
        'All manual setup and build instructions from your handoff guide were executed directly on your computer. '
        'The application built cleanly, passed all system tests without any failures, and is now ready for your '
        'final video recording and project submission.'
    )

    # Section 2: What Was Completed
    add_section_heading('2. What Was Done on Your Computer')
    add_bullet('Installed Dependencies', 'Downloaded all required project packages and created an official package lockfile with 0 vulnerabilities.')
    add_bullet('Passed 83 Automated Tests', 'Ran the full test suite. All 83 tests passed (0 failed), confirming accurate Indian language parsing, credit math, and data protection.')
    add_bullet('Release Verification', 'Checked all 37 critical files and confirmed no confidential passwords or API keys are exposed.')
    add_bullet('Production Web Build', 'Compiled the optimized user interface into the production folder (dist/) without errors.')
    add_bullet('Generated Encryption Key', 'Created a private 32-byte security key to safeguard customer data and stored it safely in your local settings (.env.local).')
    add_bullet('Booted Full Docker Stack', 'Started PostgreSQL 17.12 (18 tables across 8 migrations), Valkey 8.1.11, and Node.js 26. Health check verified active at http://localhost:8080/healthz.')
    add_bullet('Saved Code in Git', 'Saved a clean version of all files into Git under the main branch and synced with your remote repository on GitHub.')
    add_bullet('Verified Local Web App', 'Tested the web app locally; the user interface loads smoothly at http://localhost:8080 with 100% offline Local Demo Mode.')

    # Section 3: Remaining Steps for You
    add_section_heading('3. Remaining Steps for You')
    p2 = doc.add_paragraph()
    p2.paragraph_format.space_before = Pt(0)
    p2.paragraph_format.space_after = Pt(4)
    p2.paragraph_format.line_spacing = 1.15
    p2.add_run(
        'The backend and web app are currently running live at http://localhost:8080. Here are your final submission items:'
    )
    add_bullet('Test in Browser', 'Open http://localhost:8080 in Chrome or Edge to try out the voice ledger, customer search, and credit reversals.')
    add_bullet('Record Demo Video', 'Record a short video (60 to 90 seconds, maximum 3 minutes) showing the app in action. A step-by-step narration script is ready in submission/DEMO_SCRIPT.md.')
    add_bullet('Submit to Portal', 'Submit your GitHub repository link (https://github.com/U-Gaurav187/DukaanSaathi), the ready-made slide deck (submission/PITCH_DECK.pdf), and your recorded demo video.')

    # Section 4: External API Keys
    add_section_heading('4. API Keys You Need (If Connecting Live AI)')
    p3 = doc.add_paragraph()
    p3.paragraph_format.space_before = Pt(0)
    p3.paragraph_format.space_after = Pt(6)
    p3.paragraph_format.line_spacing = 1.15
    p3.add_run(
        'Note: The app runs completely offline without any API keys. If you want live voice and online AI features enabled, paste these keys into your .env.local file:'
    )

    # Table
    table = doc.add_table(rows=1, cols=3)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False

    headers = ['Service & Purpose', 'Key in .env.local', 'Where to Get It']
    widths = [Inches(2.3), Inches(2.1), Inches(2.4)]
    hdr_cells = table.rows[0].cells

    for i, title_text in enumerate(headers):
        hdr_cells[i].text = title_text
        hdr_cells[i].width = widths[i]
        p = hdr_cells[i].paragraphs[0]
        p.paragraph_format.space_before = Pt(3)
        p.paragraph_format.space_after = Pt(3)
        run = p.runs[0]
        run.font.bold = True
        run.font.size = Pt(9.5)
        run.font.color.rgb = RGBColor(255, 255, 255)
        shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="1B4D35"/>')
        hdr_cells[i]._tc.get_or_add_tcPr().append(shading)

    api_rows = [
        (
            'Sarvam AI\nTranscribes spoken voice in 6 Indian languages.',
            'SARVAM_API_KEY',
            'dashboard.sarvam.ai\n(Create free account & copy key)'
        ),
        (
            'OpenAI\nExtracts customer names and rupee amounts from speech.',
            'OPENAI_API_KEY',
            'platform.openai.com\n(API Keys -> Create secret key)'
        ),
        (
            'Supabase\nHandles shopkeeper logins and account sync.',
            'SUPABASE_URL\nSUPABASE_ANON_KEY',
            'supabase.com\n(Project Settings -> API -> copy URL and anon key)'
        )
    ]

    for row_idx, data in enumerate(api_rows):
        row_cells = table.add_row().cells
        bg_color = 'F8FAFC' if row_idx % 2 == 0 else 'FFFFFF'
        for i, val in enumerate(data):
            row_cells[i].text = val
            row_cells[i].width = widths[i]
            p = row_cells[i].paragraphs[0]
            p.paragraph_format.space_before = Pt(3)
            p.paragraph_format.space_after = Pt(3)
            if p.runs:
                p.runs[0].font.size = Pt(9)
                p.runs[0].font.color.rgb = COLOR_DARK
            shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{bg_color}"/>')
            row_cells[i]._tc.get_or_add_tcPr().append(shd)

    # Output path
    output_path = r'C:\dukh\DukaanSaathi_Execution_Report.docx'
    doc.save(output_path)
    print(f'Document successfully created at: {output_path}')

if __name__ == '__main__':
    create_report()
