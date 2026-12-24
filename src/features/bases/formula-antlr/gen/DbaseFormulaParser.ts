// Generated from /Users/bin.chen/GitHub/hermes-team/daydayos/scripts/formula/DbaseFormula.g4 by ANTLR 4.13.2
// noinspection ES6UnusedImports,JSUnusedGlobalSymbols,JSUnusedLocalSymbols

import {
	ATN,
	ATNDeserializer, DecisionState, DFA, FailedPredicateException,
	RecognitionException, NoViableAltException, BailErrorStrategy,
	Parser, ParserATNSimulator,
	RuleContext, ParserRuleContext, PredictionMode, PredictionContextCache,
	TerminalNode, RuleNode,
	Token, TokenStream,
	Interval, IntervalSet
} from 'antlr4';
// for running tests with parameters, TODO: discuss strategy for typed parameters in CI
// eslint-disable-next-line no-unused-vars
type int = number;

export default class DbaseFormulaParser extends Parser {
	public static readonly TRUE = 1;
	public static readonly FALSE = 2;
	public static readonly NULL = 3;
	public static readonly AND = 4;
	public static readonly OR = 5;
	public static readonly NOT = 6;
	public static readonly EQ = 7;
	public static readonly NEQ = 8;
	public static readonly LTE = 9;
	public static readonly GTE = 10;
	public static readonly LT = 11;
	public static readonly GT = 12;
	public static readonly AMP = 13;
	public static readonly PLUS = 14;
	public static readonly MINUS = 15;
	public static readonly STAR = 16;
	public static readonly SLASH = 17;
	public static readonly PERCENT = 18;
	public static readonly DOT = 19;
	public static readonly COMMA = 20;
	public static readonly LPAREN = 21;
	public static readonly RPAREN = 22;
	public static readonly BRACKET_REF = 23;
	public static readonly NUMBER = 24;
	public static readonly STRING = 25;
	public static readonly IDENT = 26;
	public static readonly WS = 27;
	public static override readonly EOF = Token.EOF;
	public static readonly RULE_formula = 0;
	public static readonly RULE_expr = 1;
	public static readonly RULE_orExpr = 2;
	public static readonly RULE_andExpr = 3;
	public static readonly RULE_notExpr = 4;
	public static readonly RULE_cmpExpr = 5;
	public static readonly RULE_concatExpr = 6;
	public static readonly RULE_addExpr = 7;
	public static readonly RULE_mulExpr = 8;
	public static readonly RULE_unaryExpr = 9;
	public static readonly RULE_atom = 10;
	public static readonly RULE_funcCall = 11;
	public static readonly RULE_funcName = 12;
	public static readonly RULE_argList = 13;
	public static readonly RULE_fieldRef = 14;
	public static readonly RULE_literal = 15;
	public static readonly literalNames: (string | null)[] = [ null, null, 
                                                            null, null, 
                                                            null, null, 
                                                            null, null, 
                                                            null, "'<='", 
                                                            "'>='", "'<'", 
                                                            "'>'", "'&'", 
                                                            "'+'", "'-'", 
                                                            "'*'", "'/'", 
                                                            "'%'", "'.'", 
                                                            "','", "'('", 
                                                            "')'" ];
	public static readonly symbolicNames: (string | null)[] = [ null, "TRUE", 
                                                             "FALSE", "NULL", 
                                                             "AND", "OR", 
                                                             "NOT", "EQ", 
                                                             "NEQ", "LTE", 
                                                             "GTE", "LT", 
                                                             "GT", "AMP", 
                                                             "PLUS", "MINUS", 
                                                             "STAR", "SLASH", 
                                                             "PERCENT", 
                                                             "DOT", "COMMA", 
                                                             "LPAREN", "RPAREN", 
                                                             "BRACKET_REF", 
                                                             "NUMBER", "STRING", 
                                                             "IDENT", "WS" ];
	// tslint:disable:no-trailing-whitespace
	public static readonly ruleNames: string[] = [
		"formula", "expr", "orExpr", "andExpr", "notExpr", "cmpExpr", "concatExpr", 
		"addExpr", "mulExpr", "unaryExpr", "atom", "funcCall", "funcName", "argList", 
		"fieldRef", "literal",
	];
	public get grammarFileName(): string { return "DbaseFormula.g4"; }
	public get literalNames(): (string | null)[] { return DbaseFormulaParser.literalNames; }
	public get symbolicNames(): (string | null)[] { return DbaseFormulaParser.symbolicNames; }
	public get ruleNames(): string[] { return DbaseFormulaParser.ruleNames; }
	public get serializedATN(): number[] { return DbaseFormulaParser._serializedATN; }

	protected createFailedPredicateException(predicate?: string, message?: string): FailedPredicateException {
		return new FailedPredicateException(this, predicate, message);
	}

	constructor(input: TokenStream) {
		super(input);
		this._interp = new ParserATNSimulator(this, DbaseFormulaParser._ATN, DbaseFormulaParser.DecisionsToDFA, new PredictionContextCache());
	}
	// @RuleVersion(0)
	public formula(): FormulaContext {
		let localctx: FormulaContext = new FormulaContext(this, this._ctx, this.state);
		this.enterRule(localctx, 0, DbaseFormulaParser.RULE_formula);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 33;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			if (_la===7) {
				{
				this.state = 32;
				this.match(DbaseFormulaParser.EQ);
				}
			}

			this.state = 35;
			this.expr();
			this.state = 36;
			this.match(DbaseFormulaParser.EOF);
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public expr(): ExprContext {
		let localctx: ExprContext = new ExprContext(this, this._ctx, this.state);
		this.enterRule(localctx, 2, DbaseFormulaParser.RULE_expr);
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 38;
			this.orExpr();
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public orExpr(): OrExprContext {
		let localctx: OrExprContext = new OrExprContext(this, this._ctx, this.state);
		this.enterRule(localctx, 4, DbaseFormulaParser.RULE_orExpr);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 40;
			this.andExpr();
			this.state = 45;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			while (_la===5) {
				{
				{
				this.state = 41;
				this.match(DbaseFormulaParser.OR);
				this.state = 42;
				this.andExpr();
				}
				}
				this.state = 47;
				this._errHandler.sync(this);
				_la = this._input.LA(1);
			}
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public andExpr(): AndExprContext {
		let localctx: AndExprContext = new AndExprContext(this, this._ctx, this.state);
		this.enterRule(localctx, 6, DbaseFormulaParser.RULE_andExpr);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 48;
			this.notExpr();
			this.state = 53;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			while (_la===4) {
				{
				{
				this.state = 49;
				this.match(DbaseFormulaParser.AND);
				this.state = 50;
				this.notExpr();
				}
				}
				this.state = 55;
				this._errHandler.sync(this);
				_la = this._input.LA(1);
			}
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public notExpr(): NotExprContext {
		let localctx: NotExprContext = new NotExprContext(this, this._ctx, this.state);
		this.enterRule(localctx, 8, DbaseFormulaParser.RULE_notExpr);
		try {
			this.state = 59;
			this._errHandler.sync(this);
			switch (this._input.LA(1)) {
			case 6:
				this.enterOuterAlt(localctx, 1);
				{
				this.state = 56;
				this.match(DbaseFormulaParser.NOT);
				this.state = 57;
				this.notExpr();
				}
				break;
			case 1:
			case 2:
			case 3:
			case 4:
			case 5:
			case 14:
			case 15:
			case 21:
			case 23:
			case 24:
			case 25:
			case 26:
				this.enterOuterAlt(localctx, 2);
				{
				this.state = 58;
				this.cmpExpr();
				}
				break;
			default:
				throw new NoViableAltException(this);
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public cmpExpr(): CmpExprContext {
		let localctx: CmpExprContext = new CmpExprContext(this, this._ctx, this.state);
		this.enterRule(localctx, 10, DbaseFormulaParser.RULE_cmpExpr);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 61;
			this.concatExpr();
			this.state = 64;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			if ((((_la) & ~0x1F) === 0 && ((1 << _la) & 8064) !== 0)) {
				{
				this.state = 62;
				_la = this._input.LA(1);
				if(!((((_la) & ~0x1F) === 0 && ((1 << _la) & 8064) !== 0))) {
				this._errHandler.recoverInline(this);
				}
				else {
					this._errHandler.reportMatch(this);
				    this.consume();
				}
				this.state = 63;
				this.concatExpr();
				}
			}

			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public concatExpr(): ConcatExprContext {
		let localctx: ConcatExprContext = new ConcatExprContext(this, this._ctx, this.state);
		this.enterRule(localctx, 12, DbaseFormulaParser.RULE_concatExpr);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 66;
			this.addExpr();
			this.state = 71;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			while (_la===13) {
				{
				{
				this.state = 67;
				this.match(DbaseFormulaParser.AMP);
				this.state = 68;
				this.addExpr();
				}
				}
				this.state = 73;
				this._errHandler.sync(this);
				_la = this._input.LA(1);
			}
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public addExpr(): AddExprContext {
		let localctx: AddExprContext = new AddExprContext(this, this._ctx, this.state);
		this.enterRule(localctx, 14, DbaseFormulaParser.RULE_addExpr);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 74;
			this.mulExpr();
			this.state = 79;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			while (_la===14 || _la===15) {
				{
				{
				this.state = 75;
				_la = this._input.LA(1);
				if(!(_la===14 || _la===15)) {
				this._errHandler.recoverInline(this);
				}
				else {
					this._errHandler.reportMatch(this);
				    this.consume();
				}
				this.state = 76;
				this.mulExpr();
				}
				}
				this.state = 81;
				this._errHandler.sync(this);
				_la = this._input.LA(1);
			}
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public mulExpr(): MulExprContext {
		let localctx: MulExprContext = new MulExprContext(this, this._ctx, this.state);
		this.enterRule(localctx, 16, DbaseFormulaParser.RULE_mulExpr);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 82;
			this.unaryExpr();
			this.state = 87;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			while ((((_la) & ~0x1F) === 0 && ((1 << _la) & 458752) !== 0)) {
				{
				{
				this.state = 83;
				_la = this._input.LA(1);
				if(!((((_la) & ~0x1F) === 0 && ((1 << _la) & 458752) !== 0))) {
				this._errHandler.recoverInline(this);
				}
				else {
					this._errHandler.reportMatch(this);
				    this.consume();
				}
				this.state = 84;
				this.unaryExpr();
				}
				}
				this.state = 89;
				this._errHandler.sync(this);
				_la = this._input.LA(1);
			}
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public unaryExpr(): UnaryExprContext {
		let localctx: UnaryExprContext = new UnaryExprContext(this, this._ctx, this.state);
		this.enterRule(localctx, 18, DbaseFormulaParser.RULE_unaryExpr);
		let _la: number;
		try {
			this.state = 93;
			this._errHandler.sync(this);
			switch (this._input.LA(1)) {
			case 14:
			case 15:
				this.enterOuterAlt(localctx, 1);
				{
				this.state = 90;
				_la = this._input.LA(1);
				if(!(_la===14 || _la===15)) {
				this._errHandler.recoverInline(this);
				}
				else {
					this._errHandler.reportMatch(this);
				    this.consume();
				}
				this.state = 91;
				this.unaryExpr();
				}
				break;
			case 1:
			case 2:
			case 3:
			case 4:
			case 5:
			case 21:
			case 23:
			case 24:
			case 25:
			case 26:
				this.enterOuterAlt(localctx, 2);
				{
				this.state = 92;
				this.atom();
				}
				break;
			default:
				throw new NoViableAltException(this);
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public atom(): AtomContext {
		let localctx: AtomContext = new AtomContext(this, this._ctx, this.state);
		this.enterRule(localctx, 20, DbaseFormulaParser.RULE_atom);
		try {
			this.state = 103;
			this._errHandler.sync(this);
			switch ( this._interp.adaptivePredict(this._input, 9, this._ctx) ) {
			case 1:
				localctx = new ParenExprContext(this, localctx);
				this.enterOuterAlt(localctx, 1);
				{
				this.state = 95;
				this.match(DbaseFormulaParser.LPAREN);
				this.state = 96;
				this.expr();
				this.state = 97;
				this.match(DbaseFormulaParser.RPAREN);
				}
				break;
			case 2:
				localctx = new CallExprContext(this, localctx);
				this.enterOuterAlt(localctx, 2);
				{
				this.state = 99;
				this.funcCall();
				}
				break;
			case 3:
				localctx = new FieldExprContext(this, localctx);
				this.enterOuterAlt(localctx, 3);
				{
				this.state = 100;
				this.fieldRef();
				}
				break;
			case 4:
				localctx = new VarExprContext(this, localctx);
				this.enterOuterAlt(localctx, 4);
				{
				this.state = 101;
				this.match(DbaseFormulaParser.IDENT);
				}
				break;
			case 5:
				localctx = new LiteralExprContext(this, localctx);
				this.enterOuterAlt(localctx, 5);
				{
				this.state = 102;
				this.literal();
				}
				break;
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public funcCall(): FuncCallContext {
		let localctx: FuncCallContext = new FuncCallContext(this, this._ctx, this.state);
		this.enterRule(localctx, 22, DbaseFormulaParser.RULE_funcCall);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 105;
			this.funcName();
			this.state = 106;
			this.match(DbaseFormulaParser.LPAREN);
			this.state = 108;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			if ((((_la) & ~0x1F) === 0 && ((1 << _la) & 127975550) !== 0)) {
				{
				this.state = 107;
				this.argList();
				}
			}

			this.state = 110;
			this.match(DbaseFormulaParser.RPAREN);
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public funcName(): FuncNameContext {
		let localctx: FuncNameContext = new FuncNameContext(this, this._ctx, this.state);
		this.enterRule(localctx, 24, DbaseFormulaParser.RULE_funcName);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 112;
			_la = this._input.LA(1);
			if(!((((_la) & ~0x1F) === 0 && ((1 << _la) & 67108912) !== 0))) {
			this._errHandler.recoverInline(this);
			}
			else {
				this._errHandler.reportMatch(this);
			    this.consume();
			}
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public argList(): ArgListContext {
		let localctx: ArgListContext = new ArgListContext(this, this._ctx, this.state);
		this.enterRule(localctx, 26, DbaseFormulaParser.RULE_argList);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 114;
			this.expr();
			this.state = 119;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			while (_la===20) {
				{
				{
				this.state = 115;
				this.match(DbaseFormulaParser.COMMA);
				this.state = 116;
				this.expr();
				}
				}
				this.state = 121;
				this._errHandler.sync(this);
				_la = this._input.LA(1);
			}
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public fieldRef(): FieldRefContext {
		let localctx: FieldRefContext = new FieldRefContext(this, this._ctx, this.state);
		this.enterRule(localctx, 28, DbaseFormulaParser.RULE_fieldRef);
		let _la: number;
		try {
			this.enterOuterAlt(localctx, 1);
			{
			this.state = 122;
			this.match(DbaseFormulaParser.BRACKET_REF);
			this.state = 127;
			this._errHandler.sync(this);
			_la = this._input.LA(1);
			while (_la===19) {
				{
				{
				this.state = 123;
				this.match(DbaseFormulaParser.DOT);
				this.state = 124;
				this.match(DbaseFormulaParser.BRACKET_REF);
				}
				}
				this.state = 129;
				this._errHandler.sync(this);
				_la = this._input.LA(1);
			}
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}
	// @RuleVersion(0)
	public literal(): LiteralContext {
		let localctx: LiteralContext = new LiteralContext(this, this._ctx, this.state);
		this.enterRule(localctx, 30, DbaseFormulaParser.RULE_literal);
		try {
			this.state = 135;
			this._errHandler.sync(this);
			switch (this._input.LA(1)) {
			case 24:
				localctx = new NumberLitContext(this, localctx);
				this.enterOuterAlt(localctx, 1);
				{
				this.state = 130;
				this.match(DbaseFormulaParser.NUMBER);
				}
				break;
			case 25:
				localctx = new StringLitContext(this, localctx);
				this.enterOuterAlt(localctx, 2);
				{
				this.state = 131;
				this.match(DbaseFormulaParser.STRING);
				}
				break;
			case 1:
				localctx = new TrueLitContext(this, localctx);
				this.enterOuterAlt(localctx, 3);
				{
				this.state = 132;
				this.match(DbaseFormulaParser.TRUE);
				}
				break;
			case 2:
				localctx = new FalseLitContext(this, localctx);
				this.enterOuterAlt(localctx, 4);
				{
				this.state = 133;
				this.match(DbaseFormulaParser.FALSE);
				}
				break;
			case 3:
				localctx = new NullLitContext(this, localctx);
				this.enterOuterAlt(localctx, 5);
				{
				this.state = 134;
				this.match(DbaseFormulaParser.NULL);
				}
				break;
			default:
				throw new NoViableAltException(this);
			}
		}
		catch (re) {
			if (re instanceof RecognitionException) {
				localctx.exception = re;
				this._errHandler.reportError(this, re);
				this._errHandler.recover(this, re);
			} else {
				throw re;
			}
		}
		finally {
			this.exitRule();
		}
		return localctx;
	}

	public static readonly _serializedATN: number[] = [4,1,27,138,2,0,7,0,2,
	1,7,1,2,2,7,2,2,3,7,3,2,4,7,4,2,5,7,5,2,6,7,6,2,7,7,7,2,8,7,8,2,9,7,9,2,
	10,7,10,2,11,7,11,2,12,7,12,2,13,7,13,2,14,7,14,2,15,7,15,1,0,3,0,34,8,
	0,1,0,1,0,1,0,1,1,1,1,1,2,1,2,1,2,5,2,44,8,2,10,2,12,2,47,9,2,1,3,1,3,1,
	3,5,3,52,8,3,10,3,12,3,55,9,3,1,4,1,4,1,4,3,4,60,8,4,1,5,1,5,1,5,3,5,65,
	8,5,1,6,1,6,1,6,5,6,70,8,6,10,6,12,6,73,9,6,1,7,1,7,1,7,5,7,78,8,7,10,7,
	12,7,81,9,7,1,8,1,8,1,8,5,8,86,8,8,10,8,12,8,89,9,8,1,9,1,9,1,9,3,9,94,
	8,9,1,10,1,10,1,10,1,10,1,10,1,10,1,10,1,10,3,10,104,8,10,1,11,1,11,1,11,
	3,11,109,8,11,1,11,1,11,1,12,1,12,1,13,1,13,1,13,5,13,118,8,13,10,13,12,
	13,121,9,13,1,14,1,14,1,14,5,14,126,8,14,10,14,12,14,129,9,14,1,15,1,15,
	1,15,1,15,1,15,3,15,136,8,15,1,15,0,0,16,0,2,4,6,8,10,12,14,16,18,20,22,
	24,26,28,30,0,4,1,0,7,12,1,0,14,15,1,0,16,18,2,0,4,5,26,26,141,0,33,1,0,
	0,0,2,38,1,0,0,0,4,40,1,0,0,0,6,48,1,0,0,0,8,59,1,0,0,0,10,61,1,0,0,0,12,
	66,1,0,0,0,14,74,1,0,0,0,16,82,1,0,0,0,18,93,1,0,0,0,20,103,1,0,0,0,22,
	105,1,0,0,0,24,112,1,0,0,0,26,114,1,0,0,0,28,122,1,0,0,0,30,135,1,0,0,0,
	32,34,5,7,0,0,33,32,1,0,0,0,33,34,1,0,0,0,34,35,1,0,0,0,35,36,3,2,1,0,36,
	37,5,0,0,1,37,1,1,0,0,0,38,39,3,4,2,0,39,3,1,0,0,0,40,45,3,6,3,0,41,42,
	5,5,0,0,42,44,3,6,3,0,43,41,1,0,0,0,44,47,1,0,0,0,45,43,1,0,0,0,45,46,1,
	0,0,0,46,5,1,0,0,0,47,45,1,0,0,0,48,53,3,8,4,0,49,50,5,4,0,0,50,52,3,8,
	4,0,51,49,1,0,0,0,52,55,1,0,0,0,53,51,1,0,0,0,53,54,1,0,0,0,54,7,1,0,0,
	0,55,53,1,0,0,0,56,57,5,6,0,0,57,60,3,8,4,0,58,60,3,10,5,0,59,56,1,0,0,
	0,59,58,1,0,0,0,60,9,1,0,0,0,61,64,3,12,6,0,62,63,7,0,0,0,63,65,3,12,6,
	0,64,62,1,0,0,0,64,65,1,0,0,0,65,11,1,0,0,0,66,71,3,14,7,0,67,68,5,13,0,
	0,68,70,3,14,7,0,69,67,1,0,0,0,70,73,1,0,0,0,71,69,1,0,0,0,71,72,1,0,0,
	0,72,13,1,0,0,0,73,71,1,0,0,0,74,79,3,16,8,0,75,76,7,1,0,0,76,78,3,16,8,
	0,77,75,1,0,0,0,78,81,1,0,0,0,79,77,1,0,0,0,79,80,1,0,0,0,80,15,1,0,0,0,
	81,79,1,0,0,0,82,87,3,18,9,0,83,84,7,2,0,0,84,86,3,18,9,0,85,83,1,0,0,0,
	86,89,1,0,0,0,87,85,1,0,0,0,87,88,1,0,0,0,88,17,1,0,0,0,89,87,1,0,0,0,90,
	91,7,1,0,0,91,94,3,18,9,0,92,94,3,20,10,0,93,90,1,0,0,0,93,92,1,0,0,0,94,
	19,1,0,0,0,95,96,5,21,0,0,96,97,3,2,1,0,97,98,5,22,0,0,98,104,1,0,0,0,99,
	104,3,22,11,0,100,104,3,28,14,0,101,104,5,26,0,0,102,104,3,30,15,0,103,
	95,1,0,0,0,103,99,1,0,0,0,103,100,1,0,0,0,103,101,1,0,0,0,103,102,1,0,0,
	0,104,21,1,0,0,0,105,106,3,24,12,0,106,108,5,21,0,0,107,109,3,26,13,0,108,
	107,1,0,0,0,108,109,1,0,0,0,109,110,1,0,0,0,110,111,5,22,0,0,111,23,1,0,
	0,0,112,113,7,3,0,0,113,25,1,0,0,0,114,119,3,2,1,0,115,116,5,20,0,0,116,
	118,3,2,1,0,117,115,1,0,0,0,118,121,1,0,0,0,119,117,1,0,0,0,119,120,1,0,
	0,0,120,27,1,0,0,0,121,119,1,0,0,0,122,127,5,23,0,0,123,124,5,19,0,0,124,
	126,5,23,0,0,125,123,1,0,0,0,126,129,1,0,0,0,127,125,1,0,0,0,127,128,1,
	0,0,0,128,29,1,0,0,0,129,127,1,0,0,0,130,136,5,24,0,0,131,136,5,25,0,0,
	132,136,5,1,0,0,133,136,5,2,0,0,134,136,5,3,0,0,135,130,1,0,0,0,135,131,
	1,0,0,0,135,132,1,0,0,0,135,133,1,0,0,0,135,134,1,0,0,0,136,31,1,0,0,0,
	14,33,45,53,59,64,71,79,87,93,103,108,119,127,135];

	private static __ATN: ATN;
	public static get _ATN(): ATN {
		if (!DbaseFormulaParser.__ATN) {
			DbaseFormulaParser.__ATN = new ATNDeserializer().deserialize(DbaseFormulaParser._serializedATN);
		}

		return DbaseFormulaParser.__ATN;
	}


	static DecisionsToDFA = DbaseFormulaParser._ATN.decisionToState.map( (ds: DecisionState, index: number) => new DFA(ds, index) );

}

export class FormulaContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public expr(): ExprContext {
		return this.getTypedRuleContext(ExprContext, 0) as ExprContext;
	}
	public EOF(): TerminalNode {
		return this.getToken(DbaseFormulaParser.EOF, 0);
	}
	public EQ(): TerminalNode {
		return this.getToken(DbaseFormulaParser.EQ, 0);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_formula;
	}
}


export class ExprContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public orExpr(): OrExprContext {
		return this.getTypedRuleContext(OrExprContext, 0) as OrExprContext;
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_expr;
	}
}


export class OrExprContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public andExpr_list(): AndExprContext[] {
		return this.getTypedRuleContexts(AndExprContext) as AndExprContext[];
	}
	public andExpr(i: number): AndExprContext {
		return this.getTypedRuleContext(AndExprContext, i) as AndExprContext;
	}
	public OR_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.OR);
	}
	public OR(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.OR, i);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_orExpr;
	}
}


export class AndExprContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public notExpr_list(): NotExprContext[] {
		return this.getTypedRuleContexts(NotExprContext) as NotExprContext[];
	}
	public notExpr(i: number): NotExprContext {
		return this.getTypedRuleContext(NotExprContext, i) as NotExprContext;
	}
	public AND_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.AND);
	}
	public AND(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.AND, i);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_andExpr;
	}
}


export class NotExprContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public NOT(): TerminalNode {
		return this.getToken(DbaseFormulaParser.NOT, 0);
	}
	public notExpr(): NotExprContext {
		return this.getTypedRuleContext(NotExprContext, 0) as NotExprContext;
	}
	public cmpExpr(): CmpExprContext {
		return this.getTypedRuleContext(CmpExprContext, 0) as CmpExprContext;
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_notExpr;
	}
}


export class CmpExprContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public concatExpr_list(): ConcatExprContext[] {
		return this.getTypedRuleContexts(ConcatExprContext) as ConcatExprContext[];
	}
	public concatExpr(i: number): ConcatExprContext {
		return this.getTypedRuleContext(ConcatExprContext, i) as ConcatExprContext;
	}
	public EQ(): TerminalNode {
		return this.getToken(DbaseFormulaParser.EQ, 0);
	}
	public NEQ(): TerminalNode {
		return this.getToken(DbaseFormulaParser.NEQ, 0);
	}
	public LT(): TerminalNode {
		return this.getToken(DbaseFormulaParser.LT, 0);
	}
	public LTE(): TerminalNode {
		return this.getToken(DbaseFormulaParser.LTE, 0);
	}
	public GT(): TerminalNode {
		return this.getToken(DbaseFormulaParser.GT, 0);
	}
	public GTE(): TerminalNode {
		return this.getToken(DbaseFormulaParser.GTE, 0);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_cmpExpr;
	}
}


export class ConcatExprContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public addExpr_list(): AddExprContext[] {
		return this.getTypedRuleContexts(AddExprContext) as AddExprContext[];
	}
	public addExpr(i: number): AddExprContext {
		return this.getTypedRuleContext(AddExprContext, i) as AddExprContext;
	}
	public AMP_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.AMP);
	}
	public AMP(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.AMP, i);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_concatExpr;
	}
}


export class AddExprContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public mulExpr_list(): MulExprContext[] {
		return this.getTypedRuleContexts(MulExprContext) as MulExprContext[];
	}
	public mulExpr(i: number): MulExprContext {
		return this.getTypedRuleContext(MulExprContext, i) as MulExprContext;
	}
	public PLUS_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.PLUS);
	}
	public PLUS(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.PLUS, i);
	}
	public MINUS_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.MINUS);
	}
	public MINUS(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.MINUS, i);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_addExpr;
	}
}


export class MulExprContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public unaryExpr_list(): UnaryExprContext[] {
		return this.getTypedRuleContexts(UnaryExprContext) as UnaryExprContext[];
	}
	public unaryExpr(i: number): UnaryExprContext {
		return this.getTypedRuleContext(UnaryExprContext, i) as UnaryExprContext;
	}
	public STAR_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.STAR);
	}
	public STAR(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.STAR, i);
	}
	public SLASH_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.SLASH);
	}
	public SLASH(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.SLASH, i);
	}
	public PERCENT_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.PERCENT);
	}
	public PERCENT(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.PERCENT, i);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_mulExpr;
	}
}


export class UnaryExprContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public unaryExpr(): UnaryExprContext {
		return this.getTypedRuleContext(UnaryExprContext, 0) as UnaryExprContext;
	}
	public PLUS(): TerminalNode {
		return this.getToken(DbaseFormulaParser.PLUS, 0);
	}
	public MINUS(): TerminalNode {
		return this.getToken(DbaseFormulaParser.MINUS, 0);
	}
	public atom(): AtomContext {
		return this.getTypedRuleContext(AtomContext, 0) as AtomContext;
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_unaryExpr;
	}
}


export class AtomContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_atom;
	}
	public override copyFrom(ctx: AtomContext): void {
		super.copyFrom(ctx);
	}
}
export class VarExprContext extends AtomContext {
	constructor(parser: DbaseFormulaParser, ctx: AtomContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public IDENT(): TerminalNode {
		return this.getToken(DbaseFormulaParser.IDENT, 0);
	}
}
export class LiteralExprContext extends AtomContext {
	constructor(parser: DbaseFormulaParser, ctx: AtomContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public literal(): LiteralContext {
		return this.getTypedRuleContext(LiteralContext, 0) as LiteralContext;
	}
}
export class CallExprContext extends AtomContext {
	constructor(parser: DbaseFormulaParser, ctx: AtomContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public funcCall(): FuncCallContext {
		return this.getTypedRuleContext(FuncCallContext, 0) as FuncCallContext;
	}
}
export class FieldExprContext extends AtomContext {
	constructor(parser: DbaseFormulaParser, ctx: AtomContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public fieldRef(): FieldRefContext {
		return this.getTypedRuleContext(FieldRefContext, 0) as FieldRefContext;
	}
}
export class ParenExprContext extends AtomContext {
	constructor(parser: DbaseFormulaParser, ctx: AtomContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public LPAREN(): TerminalNode {
		return this.getToken(DbaseFormulaParser.LPAREN, 0);
	}
	public expr(): ExprContext {
		return this.getTypedRuleContext(ExprContext, 0) as ExprContext;
	}
	public RPAREN(): TerminalNode {
		return this.getToken(DbaseFormulaParser.RPAREN, 0);
	}
}


export class FuncCallContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public funcName(): FuncNameContext {
		return this.getTypedRuleContext(FuncNameContext, 0) as FuncNameContext;
	}
	public LPAREN(): TerminalNode {
		return this.getToken(DbaseFormulaParser.LPAREN, 0);
	}
	public RPAREN(): TerminalNode {
		return this.getToken(DbaseFormulaParser.RPAREN, 0);
	}
	public argList(): ArgListContext {
		return this.getTypedRuleContext(ArgListContext, 0) as ArgListContext;
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_funcCall;
	}
}


export class FuncNameContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public IDENT(): TerminalNode {
		return this.getToken(DbaseFormulaParser.IDENT, 0);
	}
	public AND(): TerminalNode {
		return this.getToken(DbaseFormulaParser.AND, 0);
	}
	public OR(): TerminalNode {
		return this.getToken(DbaseFormulaParser.OR, 0);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_funcName;
	}
}


export class ArgListContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public expr_list(): ExprContext[] {
		return this.getTypedRuleContexts(ExprContext) as ExprContext[];
	}
	public expr(i: number): ExprContext {
		return this.getTypedRuleContext(ExprContext, i) as ExprContext;
	}
	public COMMA_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.COMMA);
	}
	public COMMA(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.COMMA, i);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_argList;
	}
}


export class FieldRefContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
	public BRACKET_REF_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.BRACKET_REF);
	}
	public BRACKET_REF(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.BRACKET_REF, i);
	}
	public DOT_list(): TerminalNode[] {
	    	return this.getTokens(DbaseFormulaParser.DOT);
	}
	public DOT(i: number): TerminalNode {
		return this.getToken(DbaseFormulaParser.DOT, i);
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_fieldRef;
	}
}


export class LiteralContext extends ParserRuleContext {
	constructor(parser?: DbaseFormulaParser, parent?: ParserRuleContext, invokingState?: number) {
		super(parent, invokingState);
    	this.parser = parser;
	}
    public get ruleIndex(): number {
    	return DbaseFormulaParser.RULE_literal;
	}
	public override copyFrom(ctx: LiteralContext): void {
		super.copyFrom(ctx);
	}
}
export class NullLitContext extends LiteralContext {
	constructor(parser: DbaseFormulaParser, ctx: LiteralContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public NULL(): TerminalNode {
		return this.getToken(DbaseFormulaParser.NULL, 0);
	}
}
export class NumberLitContext extends LiteralContext {
	constructor(parser: DbaseFormulaParser, ctx: LiteralContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public NUMBER(): TerminalNode {
		return this.getToken(DbaseFormulaParser.NUMBER, 0);
	}
}
export class FalseLitContext extends LiteralContext {
	constructor(parser: DbaseFormulaParser, ctx: LiteralContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public FALSE(): TerminalNode {
		return this.getToken(DbaseFormulaParser.FALSE, 0);
	}
}
export class TrueLitContext extends LiteralContext {
	constructor(parser: DbaseFormulaParser, ctx: LiteralContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public TRUE(): TerminalNode {
		return this.getToken(DbaseFormulaParser.TRUE, 0);
	}
}
export class StringLitContext extends LiteralContext {
	constructor(parser: DbaseFormulaParser, ctx: LiteralContext) {
		super(parser, ctx.parentCtx, ctx.invokingState);
		super.copyFrom(ctx);
	}
	public STRING(): TerminalNode {
		return this.getToken(DbaseFormulaParser.STRING, 0);
	}
}
