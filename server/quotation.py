"""Render one customer-facing freight quote from a restricted JSON record on stdin."""
import json
import sys
from datetime import date
from io import BytesIO
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

for style, file in [('Body','lato/Lato-Regular'),('Strong','lato/Lato-Bold'),
                    ('Heavy','lato/Lato-Heavy'),('Fallback','dejavu/DejaVuSans')]:
    pdfmetrics.registerFont(TTFont(style, '/usr/share/fonts/truetype/'+file+'.ttf'))

W, H = A4
LEFT = 42
RIGHT = W - LEFT
WIDTH = RIGHT - LEFT
INK, DEEP, MUTED = '#102F2C', '#062E2D', '#526D69'
LIME, SOFT, LINE = '#C3F65A', '#EFF6F4', '#D8E6E2'
WHITE = '#FFFFFF'


def font(text, style):
    for family in (style, 'Fallback'):
        glyphs = pdfmetrics.getFont(family).face.charWidths
        if all(ord(ch) in glyphs for ch in text):
            return family
    raise ValueError('unsupported character')


def wrap(value, width, size, style='Body'):
    text = ' '.join(str(value).split())
    family = font(text, style)
    lines = []
    while text:
        used = 0
        end = 0
        for char in text:
            used += pdfmetrics.stringWidth(char, family, size)
            if used > width:
                break
            end += 1
        if end < len(text):
            end = max(1, text.rfind(' ', 0, end + 1) or end) if ' ' in text[:end+1] else max(1,end)
        lines.append(text[:end])
        text = text[end:].lstrip()
    return lines or ['']


def human_date(value):
    return date.fromisoformat(value).strftime('%d %b %Y')


class Quotation:
    def __init__(self, data):
        self.data = data
        self.buffer = BytesIO()
        self.canvas = Canvas(self.buffer, pagesize=A4, pageCompression=1, invariant=1)
        self.canvas.setTitle('Freight quotation '+data['reference']+' v'+str(data['version']))
        self.canvas.setAuthor('Flow Freight Operations')
        self.page = 0
        self.start()

    def text(self, x, top, value, size=11, style='Body', color=INK, right=False):
        c = self.canvas
        c.setFillColor(HexColor(color))
        c.setFont(font(value,style),size)
        draw = c.drawRightString if right else c.drawString
        draw(x,H-top-size,value)

    def block(self, x, top, width, height, color, radius=0):
        self.canvas.setFillColor(HexColor(color))
        self.canvas.roundRect(x,H-top-height,width,height,radius,stroke=0,fill=1)

    def start(self):
        c = self.canvas
        self.page += 1
        self.block(0,0,W,100,DEEP)
        c.setFillColor(HexColor(LIME))
        for i, length in enumerate((30,23,14)):
            x,y = LEFT+7-3*i,H-34-9*i
            p=c.beginPath()
            p.moveTo(x,y)
            p.lineTo(x+length,y)
            p.lineTo(x+length-4,y-6)
            p.lineTo(x-4,y-6)
            p.close()
            c.drawPath(p,stroke=0,fill=1)
        self.text(LEFT+42,25,'Flow',28,'Heavy',WHITE)
        self.text(LEFT,65,'FREIGHT OPERATIONS',8,'Strong','#B7D8D1')
        self.text(RIGHT,24,'Freight quotation',21,'Strong',WHITE,True)
        self.text(RIGHT,57,self.data['reference']+'   /   Version '+str(self.data['version']),10.5,'Strong',LIME,True)
        self.block(LEFT,H-51,WIDTH,0.7,LINE)
        self.text(LEFT,H-38,'Flow Freight Operations',9,'Strong',MUTED)
        self.text(RIGHT,H-38,self.data['reference']+'    /    Page '+str(self.page),9,'Body',MUTED,True)
        self.top = 123

    def room(self, height):
        if self.top+height > H-66:
            self.canvas.showPage()
            self.start()

    def row(self, pairs):
        cols = [(LEFT,WIDTH*.52-16),(LEFT+WIDTH*.52,WIDTH*.48)]
        contents = [wrap(value,cols[i][1],11,'Strong') for i,(_,value) in enumerate(pairs)]
        height = 34+14*max(map(len,contents))
        self.room(height)
        for i,(key,_) in enumerate(pairs):
            x = cols[i][0]
            self.text(x,self.top+6,key,9,'Body',MUTED)
            for j,line in enumerate(contents[i]):
                self.text(x,self.top+20+14*j,line,11,'Strong')
        self.top += height
        self.block(LEFT,self.top-3,WIDTH,.55,LINE)

    def build(self):
        d = self.data
        customer = wrap(d['company'] or d['contact'],245,14,'Strong')
        additional = []
        if d['company'] and d['contact'] != d['company']:
            additional += wrap(d['contact'],245,10)
        additional += wrap(d['recipient'],245,10)
        self.text(LEFT,self.top,'PREPARED FOR',8,'Heavy',MUTED)
        for idx,(label,value) in enumerate((('ISSUED',d['issued']),('VALID THROUGH',d['validity']))):
            x=LEFT+WIDTH*.52+idx*126
            self.text(x,self.top,label,8,'Heavy',MUTED)
            self.text(x,self.top+17,human_date(value),11,'Strong')
        self.top += 13
        for line in customer:
            self.text(LEFT,self.top,line,14,'Strong')
            self.top += 18
        self.top += 2
        for line in additional:
            self.text(LEFT,self.top,line,10,'Body',MUTED)
            self.top += 13
        self.top += 19
        route=[wrap(d[k],WIDTH/2-62,15,'Heavy') for k in ('origin','destination')]
        height = 51+19*max(map(len,route))
        self.room(height)
        self.block(LEFT,self.top,WIDTH,height,SOFT,9)
        for i,label in enumerate(('ORIGIN','DESTINATION')):
            x = LEFT+18 if not i else W/2+36
            self.text(x,self.top+14,label,8,'Heavy',MUTED)
            for j,line in enumerate(route[i]):
                self.text(x,self.top+28+j*19,line,15,'Heavy')
        c = self.canvas
        y = H-self.top-height/2
        c.setFillColor(HexColor(LIME))
        c.circle(W/2,y,14,stroke=0,fill=1)
        c.setStrokeColor(HexColor(INK))
        c.setLineWidth(1.4)
        c.line(W/2-6,y,W/2+6,y)
        for sign in (-1,1):
            c.line(W/2+6,y,W/2+1,y+sign*5)
        self.top+=height+18
        self.room(80)
        self.text(LEFT,self.top,'Shipment details',14,'Heavy')
        self.top+=25
        self.row([('Transport',d['mode']+' freight'),('Pickup date',d['pickup'])])
        self.row([('Cargo',d['cargo']),('Weight',d['weight'])])
        self.row([('Dimensions',d['dimensions']),('Documents',d['documents'])])
        self.row([('Service',d['service']),('Carrier or agent',d['carrier'])])
        self.top+=16
        terms=wrap(d['terms'],WIDTH,10)
        self.room(128+len(terms)*14)
        self.block(LEFT,self.top,WIDTH,62,DEEP,9)
        self.text(LEFT+18,self.top+21,'Total quotation',13,'Strong',WHITE)
        self.text(RIGHT-18,self.top+15,d['currency']+' '+d['total'],21,'Heavy',LIME,True)
        self.top+=83
        self.text(LEFT,self.top,'Terms and exclusions',11,'Heavy')
        self.top+=19
        for line in terms:
            self.text(LEFT,self.top,line,10,'Body',MUTED)
            self.top+=14
        self.top+=17
        self.room(30)
        self.text(LEFT,self.top,'To proceed or ask a question, reply to the email that included this quotation.',10,'Strong')
        c.save()
        return self.buffer.getvalue()


if __name__ == '__main__':
    try:
        sys.stdout.buffer.write(Quotation(json.load(sys.stdin)).build())
    except ValueError as ex:
        if str(ex) == 'unsupported character':
            sys.exit(42)
        raise
