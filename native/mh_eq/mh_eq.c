/* STM.audio ekolayzır eklentisi (LADSPA, mono; alsaequal her kanal için ayrı örnek çalıştırır).
 *
 * Tek aşamada: ön kazanç + 10 bant grafik EQ (31 Hz .. 16 kHz, oktav) + NP bant parametrik EQ.
 * Hepsi art arda bağlı ikinci derece süzgeçler (RBJ "Audio EQ Cookbook"); kazancı 0 olan bant atlanır.
 *
 * alsaequal her denetimi 0..100 tam sayıya böler, bu yüzden aralıklar ona göre seçildi:
 *   kazanç   -12.5 .. +12.5 dB  -> 0.25 dB adım
 *   ön kazanç  -25 .. 0 dB      -> 0.25 dB adım
 *   frekans  f = 20 * 2^((kaba + ince) / 10);  kaba 0..100 (1/10 oktav), ince -0.5..+0.5 (1/1000 oktav)
 *   Q        0.1 * 200^(q/100)  -> 0.1 .. 20
 *   tür      0 kapalı, 1 tepe (peak), 2 alçak raf (low shelf), 3 yüksek raf (high shelf)
 *
 * Derleme: make   (gcc -O2 -shared -fPIC)   ->  mh_eq.so, etiket "MhEq"
 */
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include "ladspa.h"

#define NG 10                 /* grafik bant */
#define NP 10                 /* parametrik bant */
#define PP 5                  /* parametrik bant başına denetim: tür, kaba f, ince f, kazanç, Q */
#define PORT_IN 0
#define PORT_OUT 1
#define PORT_PRE 2
#define PORT_G 3
#define PORT_P (PORT_G + NG)
#define NPORTS (PORT_P + NP * PP)
#define NCTL (NPORTS - 2)
#define NSEC (NG + NP)

static const double GF[NG] = {31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000};
#define GRAPHIC_Q 1.41

typedef struct { double b0, b1, b2, a1, a2, z1, z2; int on; } Biquad;

typedef struct {
    double fs;
    LADSPA_Data *port[NPORTS];
    LADSPA_Data last[NCTL];
    int primed;
    double pre;
    Biquad s[NSEC];
} MhEq;

static void bq_set(Biquad *q, int type, double fs, double f, double gdb, double Q) {
    if (type == 0 || fabs(gdb) < 0.01) { q->on = 0; q->z1 = q->z2 = 0; return; }
    if (f > fs * 0.45) f = fs * 0.45;
    if (f < 10) f = 10;
    if (Q < 0.05) Q = 0.05;
    double A = pow(10.0, gdb / 40.0), w = 2.0 * M_PI * f / fs, cs = cos(w), sn = sin(w), al = sn / (2.0 * Q);
    double b0, b1, b2, a0, a1, a2;
    if (type == 1) {                                   /* tepe */
        b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A;
        a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A;
    } else {
        double sq = 2.0 * sqrt(A) * al;
        if (type == 2) {                               /* alçak raf */
            b0 = A * ((A + 1) - (A - 1) * cs + sq); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - sq);
            a0 = (A + 1) + (A - 1) * cs + sq;       a1 = -2 * ((A - 1) + (A + 1) * cs);    a2 = (A + 1) + (A - 1) * cs - sq;
        } else {                                       /* yüksek raf */
            b0 = A * ((A + 1) + (A - 1) * cs + sq); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - sq);
            a0 = (A + 1) - (A - 1) * cs + sq;       a1 = 2 * ((A - 1) - (A + 1) * cs);      a2 = (A + 1) - (A - 1) * cs - sq;
        }
    }
    q->b0 = b0 / a0; q->b1 = b1 / a0; q->b2 = b2 / a0; q->a1 = a1 / a0; q->a2 = a2 / a0;
    q->on = 1;
}

static void update(MhEq *e) {
    int changed = !e->primed;
    for (int i = 0; i < NCTL; i++) {
        LADSPA_Data v = e->port[i + 2] ? *e->port[i + 2] : 0;
        if (v != e->last[i]) { e->last[i] = v; changed = 1; }
    }
    if (!changed) return;
    e->primed = 1;
    const LADSPA_Data *c = e->last;
    e->pre = pow(10.0, c[0] / 20.0);
    for (int i = 0; i < NG; i++) bq_set(&e->s[i], 1, e->fs, GF[i], c[1 + i], GRAPHIC_Q);
    for (int i = 0; i < NP; i++) {
        const LADSPA_Data *p = c + 1 + NG + i * PP;
        int type = (int)floor(p[0] + 0.5);
        double f = 20.0 * pow(2.0, (p[1] + p[2]) / 10.0);
        double Q = 0.1 * pow(200.0, p[4] / 100.0);
        bq_set(&e->s[NG + i], type < 0 || type > 3 ? 0 : type, e->fs, f, p[3], Q);
    }
}

static LADSPA_Handle instantiate(const LADSPA_Descriptor *d, unsigned long rate) {
    (void)d;
    MhEq *e = calloc(1, sizeof(MhEq));
    if (e) e->fs = (double)rate;
    return e;
}
static void connect_port(LADSPA_Handle h, unsigned long port, LADSPA_Data *data) {
    if (port < NPORTS) ((MhEq *)h)->port[port] = data;
}
static void activate(LADSPA_Handle h) {
    MhEq *e = h;
    e->primed = 0;
    for (int i = 0; i < NSEC; i++) e->s[i].z1 = e->s[i].z2 = 0;
}
static void run(LADSPA_Handle h, unsigned long n) {
    MhEq *e = h;
    const LADSPA_Data *in = e->port[PORT_IN];
    LADSPA_Data *out = e->port[PORT_OUT];
    if (!in || !out) return;
    update(e);
    Biquad *act[NSEC]; int na = 0;
    for (int i = 0; i < NSEC; i++) if (e->s[i].on) act[na++] = &e->s[i];
    const double pre = e->pre;
    for (unsigned long k = 0; k < n; k++) {
        double x = in[k] * pre;
        for (int i = 0; i < na; i++) {                 /* transposed direct form II */
            Biquad *q = act[i];
            double y = q->b0 * x + q->z1;
            q->z1 = q->b1 * x - q->a1 * y + q->z2;
            q->z2 = q->b2 * x - q->a2 * y;
            x = y;
        }
        out[k] = (LADSPA_Data)x;
    }
    for (int i = 0; i < na; i++) {                     /* denormal sayılar işlemciyi yormasın */
        if (fabs(act[i]->z1) < 1e-25) act[i]->z1 = 0;
        if (fabs(act[i]->z2) < 1e-25) act[i]->z2 = 0;
    }
}
static void cleanup(LADSPA_Handle h) { free(h); }

static LADSPA_Descriptor *desc;
static char names[NPORTS][24];

static void set_hint(LADSPA_PortRangeHint *h, LADSPA_Data lo, LADSPA_Data hi, int def) {
    h->HintDescriptor = LADSPA_HINT_BOUNDED_BELOW | LADSPA_HINT_BOUNDED_ABOVE | def;
    h->LowerBound = lo; h->UpperBound = hi;
}

__attribute__((constructor)) static void init(void) {
    desc = calloc(1, sizeof(LADSPA_Descriptor));
    if (!desc) return;
    LADSPA_PortDescriptor *pd = calloc(NPORTS, sizeof(LADSPA_PortDescriptor));
    LADSPA_PortRangeHint *ph = calloc(NPORTS, sizeof(LADSPA_PortRangeHint));
    const char **pn = calloc(NPORTS, sizeof(char *));
    for (int i = 0; i < NPORTS; i++) { pd[i] = LADSPA_PORT_INPUT | LADSPA_PORT_CONTROL; pn[i] = names[i]; }
    pd[PORT_IN] = LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO;   strcpy(names[PORT_IN], "in");
    pd[PORT_OUT] = LADSPA_PORT_OUTPUT | LADSPA_PORT_AUDIO; strcpy(names[PORT_OUT], "out");
    strcpy(names[PORT_PRE], "pre");
    set_hint(&ph[PORT_PRE], -25, 0, LADSPA_HINT_DEFAULT_MAXIMUM);
    for (int i = 0; i < NG; i++) {
        names[PORT_G + i][0] = 'g'; names[PORT_G + i][1] = '0' + i; names[PORT_G + i][2] = 0;
        set_hint(&ph[PORT_G + i], -12.5, 12.5, LADSPA_HINT_DEFAULT_MIDDLE);
    }
    static const char *suf[PP] = {"t", "c", "i", "g", "q"};
    for (int i = 0; i < NP; i++) {
        for (int k = 0; k < PP; k++) {
            char *nm = names[PORT_P + i * PP + k];
            nm[0] = 'p'; nm[1] = '0' + i; nm[2] = suf[k][0]; nm[3] = 0;
        }
        LADSPA_PortRangeHint *h = &ph[PORT_P + i * PP];
        set_hint(&h[0], 0, 3, LADSPA_HINT_DEFAULT_MINIMUM);
        set_hint(&h[1], 0, 100, LADSPA_HINT_DEFAULT_MIDDLE);
        set_hint(&h[2], -0.5, 0.5, LADSPA_HINT_DEFAULT_MIDDLE);
        set_hint(&h[3], -12.5, 12.5, LADSPA_HINT_DEFAULT_MIDDLE);
        set_hint(&h[4], 0, 100, LADSPA_HINT_DEFAULT_MIDDLE);
    }
    desc->UniqueID = 0x53544d01;
    desc->Label = "MhEq";
    desc->Properties = LADSPA_PROPERTY_HARD_RT_CAPABLE;
    desc->Name = "STM.audio graphic + parametric EQ";
    desc->Maker = "STM.audio";
    desc->Copyright = "GPL";
    desc->PortCount = NPORTS;
    desc->PortDescriptors = pd;
    desc->PortNames = pn;
    desc->PortRangeHints = ph;
    desc->instantiate = instantiate;
    desc->connect_port = connect_port;
    desc->activate = activate;
    desc->run = run;
    desc->cleanup = cleanup;
}

const LADSPA_Descriptor *ladspa_descriptor(unsigned long index) { return index == 0 ? desc : NULL; }
