# Generated from /Users/bin.chen/GitHub/hermes-team/daydayos/scripts/formula/DbaseFormula.g4 by ANTLR 4.13.2
# encoding: utf-8
from antlr4 import *
from io import StringIO
import sys
if sys.version_info[1] > 5:
	from typing import TextIO
else:
	from typing.io import TextIO

def serializedATN():
    return [
        4,1,27,138,2,0,7,0,2,1,7,1,2,2,7,2,2,3,7,3,2,4,7,4,2,5,7,5,2,6,7,
        6,2,7,7,7,2,8,7,8,2,9,7,9,2,10,7,10,2,11,7,11,2,12,7,12,2,13,7,13,
        2,14,7,14,2,15,7,15,1,0,3,0,34,8,0,1,0,1,0,1,0,1,1,1,1,1,2,1,2,1,
        2,5,2,44,8,2,10,2,12,2,47,9,2,1,3,1,3,1,3,5,3,52,8,3,10,3,12,3,55,
        9,3,1,4,1,4,1,4,3,4,60,8,4,1,5,1,5,1,5,3,5,65,8,5,1,6,1,6,1,6,5,
        6,70,8,6,10,6,12,6,73,9,6,1,7,1,7,1,7,5,7,78,8,7,10,7,12,7,81,9,
        7,1,8,1,8,1,8,5,8,86,8,8,10,8,12,8,89,9,8,1,9,1,9,1,9,3,9,94,8,9,
        1,10,1,10,1,10,1,10,1,10,1,10,1,10,1,10,3,10,104,8,10,1,11,1,11,
        1,11,3,11,109,8,11,1,11,1,11,1,12,1,12,1,13,1,13,1,13,5,13,118,8,
        13,10,13,12,13,121,9,13,1,14,1,14,1,14,5,14,126,8,14,10,14,12,14,
        129,9,14,1,15,1,15,1,15,1,15,1,15,3,15,136,8,15,1,15,0,0,16,0,2,
        4,6,8,10,12,14,16,18,20,22,24,26,28,30,0,4,1,0,7,12,1,0,14,15,1,
        0,16,18,2,0,4,5,26,26,141,0,33,1,0,0,0,2,38,1,0,0,0,4,40,1,0,0,0,
        6,48,1,0,0,0,8,59,1,0,0,0,10,61,1,0,0,0,12,66,1,0,0,0,14,74,1,0,
        0,0,16,82,1,0,0,0,18,93,1,0,0,0,20,103,1,0,0,0,22,105,1,0,0,0,24,
        112,1,0,0,0,26,114,1,0,0,0,28,122,1,0,0,0,30,135,1,0,0,0,32,34,5,
        7,0,0,33,32,1,0,0,0,33,34,1,0,0,0,34,35,1,0,0,0,35,36,3,2,1,0,36,
        37,5,0,0,1,37,1,1,0,0,0,38,39,3,4,2,0,39,3,1,0,0,0,40,45,3,6,3,0,
        41,42,5,5,0,0,42,44,3,6,3,0,43,41,1,0,0,0,44,47,1,0,0,0,45,43,1,
        0,0,0,45,46,1,0,0,0,46,5,1,0,0,0,47,45,1,0,0,0,48,53,3,8,4,0,49,
        50,5,4,0,0,50,52,3,8,4,0,51,49,1,0,0,0,52,55,1,0,0,0,53,51,1,0,0,
        0,53,54,1,0,0,0,54,7,1,0,0,0,55,53,1,0,0,0,56,57,5,6,0,0,57,60,3,
        8,4,0,58,60,3,10,5,0,59,56,1,0,0,0,59,58,1,0,0,0,60,9,1,0,0,0,61,
        64,3,12,6,0,62,63,7,0,0,0,63,65,3,12,6,0,64,62,1,0,0,0,64,65,1,0,
        0,0,65,11,1,0,0,0,66,71,3,14,7,0,67,68,5,13,0,0,68,70,3,14,7,0,69,
        67,1,0,0,0,70,73,1,0,0,0,71,69,1,0,0,0,71,72,1,0,0,0,72,13,1,0,0,
        0,73,71,1,0,0,0,74,79,3,16,8,0,75,76,7,1,0,0,76,78,3,16,8,0,77,75,
        1,0,0,0,78,81,1,0,0,0,79,77,1,0,0,0,79,80,1,0,0,0,80,15,1,0,0,0,
        81,79,1,0,0,0,82,87,3,18,9,0,83,84,7,2,0,0,84,86,3,18,9,0,85,83,
        1,0,0,0,86,89,1,0,0,0,87,85,1,0,0,0,87,88,1,0,0,0,88,17,1,0,0,0,
        89,87,1,0,0,0,90,91,7,1,0,0,91,94,3,18,9,0,92,94,3,20,10,0,93,90,
        1,0,0,0,93,92,1,0,0,0,94,19,1,0,0,0,95,96,5,21,0,0,96,97,3,2,1,0,
        97,98,5,22,0,0,98,104,1,0,0,0,99,104,3,22,11,0,100,104,3,28,14,0,
        101,104,5,26,0,0,102,104,3,30,15,0,103,95,1,0,0,0,103,99,1,0,0,0,
        103,100,1,0,0,0,103,101,1,0,0,0,103,102,1,0,0,0,104,21,1,0,0,0,105,
        106,3,24,12,0,106,108,5,21,0,0,107,109,3,26,13,0,108,107,1,0,0,0,
        108,109,1,0,0,0,109,110,1,0,0,0,110,111,5,22,0,0,111,23,1,0,0,0,
        112,113,7,3,0,0,113,25,1,0,0,0,114,119,3,2,1,0,115,116,5,20,0,0,
        116,118,3,2,1,0,117,115,1,0,0,0,118,121,1,0,0,0,119,117,1,0,0,0,
        119,120,1,0,0,0,120,27,1,0,0,0,121,119,1,0,0,0,122,127,5,23,0,0,
        123,124,5,19,0,0,124,126,5,23,0,0,125,123,1,0,0,0,126,129,1,0,0,
        0,127,125,1,0,0,0,127,128,1,0,0,0,128,29,1,0,0,0,129,127,1,0,0,0,
        130,136,5,24,0,0,131,136,5,25,0,0,132,136,5,1,0,0,133,136,5,2,0,
        0,134,136,5,3,0,0,135,130,1,0,0,0,135,131,1,0,0,0,135,132,1,0,0,
        0,135,133,1,0,0,0,135,134,1,0,0,0,136,31,1,0,0,0,14,33,45,53,59,
        64,71,79,87,93,103,108,119,127,135
    ]

class DbaseFormulaParser ( Parser ):

    grammarFileName = "DbaseFormula.g4"

    atn = ATNDeserializer().deserialize(serializedATN())

    decisionsToDFA = [ DFA(ds, i) for i, ds in enumerate(atn.decisionToState) ]

    sharedContextCache = PredictionContextCache()

    literalNames = [ "<INVALID>", "<INVALID>", "<INVALID>", "<INVALID>", 
                     "<INVALID>", "<INVALID>", "<INVALID>", "<INVALID>", 
                     "<INVALID>", "'<='", "'>='", "'<'", "'>'", "'&'", "'+'", 
                     "'-'", "'*'", "'/'", "'%'", "'.'", "','", "'('", "')'" ]

    symbolicNames = [ "<INVALID>", "TRUE", "FALSE", "NULL", "AND", "OR", 
                      "NOT", "EQ", "NEQ", "LTE", "GTE", "LT", "GT", "AMP", 
                      "PLUS", "MINUS", "STAR", "SLASH", "PERCENT", "DOT", 
                      "COMMA", "LPAREN", "RPAREN", "BRACKET_REF", "NUMBER", 
                      "STRING", "IDENT", "WS" ]

    RULE_formula = 0
    RULE_expr = 1
    RULE_orExpr = 2
    RULE_andExpr = 3
    RULE_notExpr = 4
    RULE_cmpExpr = 5
    RULE_concatExpr = 6
    RULE_addExpr = 7
    RULE_mulExpr = 8
    RULE_unaryExpr = 9
    RULE_atom = 10
    RULE_funcCall = 11
    RULE_funcName = 12
    RULE_argList = 13
    RULE_fieldRef = 14
    RULE_literal = 15

    ruleNames =  [ "formula", "expr", "orExpr", "andExpr", "notExpr", "cmpExpr", 
                   "concatExpr", "addExpr", "mulExpr", "unaryExpr", "atom", 
                   "funcCall", "funcName", "argList", "fieldRef", "literal" ]

    EOF = Token.EOF
    TRUE=1
    FALSE=2
    NULL=3
    AND=4
    OR=5
    NOT=6
    EQ=7
    NEQ=8
    LTE=9
    GTE=10
    LT=11
    GT=12
    AMP=13
    PLUS=14
    MINUS=15
    STAR=16
    SLASH=17
    PERCENT=18
    DOT=19
    COMMA=20
    LPAREN=21
    RPAREN=22
    BRACKET_REF=23
    NUMBER=24
    STRING=25
    IDENT=26
    WS=27

    def __init__(self, input:TokenStream, output:TextIO = sys.stdout):
        super().__init__(input, output)
        self.checkVersion("4.13.2")
        self._interp = ParserATNSimulator(self, self.atn, self.decisionsToDFA, self.sharedContextCache)
        self._predicates = None




    class FormulaContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def expr(self):
            return self.getTypedRuleContext(DbaseFormulaParser.ExprContext,0)


        def EOF(self):
            return self.getToken(DbaseFormulaParser.EOF, 0)

        def EQ(self):
            return self.getToken(DbaseFormulaParser.EQ, 0)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_formula

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitFormula" ):
                return visitor.visitFormula(self)
            else:
                return visitor.visitChildren(self)




    def formula(self):

        localctx = DbaseFormulaParser.FormulaContext(self, self._ctx, self.state)
        self.enterRule(localctx, 0, self.RULE_formula)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 33
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            if _la==7:
                self.state = 32
                self.match(DbaseFormulaParser.EQ)


            self.state = 35
            self.expr()
            self.state = 36
            self.match(DbaseFormulaParser.EOF)
        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class ExprContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def orExpr(self):
            return self.getTypedRuleContext(DbaseFormulaParser.OrExprContext,0)


        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_expr

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitExpr" ):
                return visitor.visitExpr(self)
            else:
                return visitor.visitChildren(self)




    def expr(self):

        localctx = DbaseFormulaParser.ExprContext(self, self._ctx, self.state)
        self.enterRule(localctx, 2, self.RULE_expr)
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 38
            self.orExpr()
        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class OrExprContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def andExpr(self, i:int=None):
            if i is None:
                return self.getTypedRuleContexts(DbaseFormulaParser.AndExprContext)
            else:
                return self.getTypedRuleContext(DbaseFormulaParser.AndExprContext,i)


        def OR(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.OR)
            else:
                return self.getToken(DbaseFormulaParser.OR, i)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_orExpr

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitOrExpr" ):
                return visitor.visitOrExpr(self)
            else:
                return visitor.visitChildren(self)




    def orExpr(self):

        localctx = DbaseFormulaParser.OrExprContext(self, self._ctx, self.state)
        self.enterRule(localctx, 4, self.RULE_orExpr)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 40
            self.andExpr()
            self.state = 45
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            while _la==5:
                self.state = 41
                self.match(DbaseFormulaParser.OR)
                self.state = 42
                self.andExpr()
                self.state = 47
                self._errHandler.sync(self)
                _la = self._input.LA(1)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class AndExprContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def notExpr(self, i:int=None):
            if i is None:
                return self.getTypedRuleContexts(DbaseFormulaParser.NotExprContext)
            else:
                return self.getTypedRuleContext(DbaseFormulaParser.NotExprContext,i)


        def AND(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.AND)
            else:
                return self.getToken(DbaseFormulaParser.AND, i)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_andExpr

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitAndExpr" ):
                return visitor.visitAndExpr(self)
            else:
                return visitor.visitChildren(self)




    def andExpr(self):

        localctx = DbaseFormulaParser.AndExprContext(self, self._ctx, self.state)
        self.enterRule(localctx, 6, self.RULE_andExpr)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 48
            self.notExpr()
            self.state = 53
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            while _la==4:
                self.state = 49
                self.match(DbaseFormulaParser.AND)
                self.state = 50
                self.notExpr()
                self.state = 55
                self._errHandler.sync(self)
                _la = self._input.LA(1)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class NotExprContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def NOT(self):
            return self.getToken(DbaseFormulaParser.NOT, 0)

        def notExpr(self):
            return self.getTypedRuleContext(DbaseFormulaParser.NotExprContext,0)


        def cmpExpr(self):
            return self.getTypedRuleContext(DbaseFormulaParser.CmpExprContext,0)


        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_notExpr

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitNotExpr" ):
                return visitor.visitNotExpr(self)
            else:
                return visitor.visitChildren(self)




    def notExpr(self):

        localctx = DbaseFormulaParser.NotExprContext(self, self._ctx, self.state)
        self.enterRule(localctx, 8, self.RULE_notExpr)
        try:
            self.state = 59
            self._errHandler.sync(self)
            token = self._input.LA(1)
            if token in [6]:
                self.enterOuterAlt(localctx, 1)
                self.state = 56
                self.match(DbaseFormulaParser.NOT)
                self.state = 57
                self.notExpr()
                pass
            elif token in [1, 2, 3, 4, 5, 14, 15, 21, 23, 24, 25, 26]:
                self.enterOuterAlt(localctx, 2)
                self.state = 58
                self.cmpExpr()
                pass
            else:
                raise NoViableAltException(self)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class CmpExprContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def concatExpr(self, i:int=None):
            if i is None:
                return self.getTypedRuleContexts(DbaseFormulaParser.ConcatExprContext)
            else:
                return self.getTypedRuleContext(DbaseFormulaParser.ConcatExprContext,i)


        def EQ(self):
            return self.getToken(DbaseFormulaParser.EQ, 0)

        def NEQ(self):
            return self.getToken(DbaseFormulaParser.NEQ, 0)

        def LT(self):
            return self.getToken(DbaseFormulaParser.LT, 0)

        def LTE(self):
            return self.getToken(DbaseFormulaParser.LTE, 0)

        def GT(self):
            return self.getToken(DbaseFormulaParser.GT, 0)

        def GTE(self):
            return self.getToken(DbaseFormulaParser.GTE, 0)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_cmpExpr

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitCmpExpr" ):
                return visitor.visitCmpExpr(self)
            else:
                return visitor.visitChildren(self)




    def cmpExpr(self):

        localctx = DbaseFormulaParser.CmpExprContext(self, self._ctx, self.state)
        self.enterRule(localctx, 10, self.RULE_cmpExpr)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 61
            self.concatExpr()
            self.state = 64
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            if (((_la) & ~0x3f) == 0 and ((1 << _la) & 8064) != 0):
                self.state = 62
                _la = self._input.LA(1)
                if not((((_la) & ~0x3f) == 0 and ((1 << _la) & 8064) != 0)):
                    self._errHandler.recoverInline(self)
                else:
                    self._errHandler.reportMatch(self)
                    self.consume()
                self.state = 63
                self.concatExpr()


        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class ConcatExprContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def addExpr(self, i:int=None):
            if i is None:
                return self.getTypedRuleContexts(DbaseFormulaParser.AddExprContext)
            else:
                return self.getTypedRuleContext(DbaseFormulaParser.AddExprContext,i)


        def AMP(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.AMP)
            else:
                return self.getToken(DbaseFormulaParser.AMP, i)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_concatExpr

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitConcatExpr" ):
                return visitor.visitConcatExpr(self)
            else:
                return visitor.visitChildren(self)




    def concatExpr(self):

        localctx = DbaseFormulaParser.ConcatExprContext(self, self._ctx, self.state)
        self.enterRule(localctx, 12, self.RULE_concatExpr)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 66
            self.addExpr()
            self.state = 71
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            while _la==13:
                self.state = 67
                self.match(DbaseFormulaParser.AMP)
                self.state = 68
                self.addExpr()
                self.state = 73
                self._errHandler.sync(self)
                _la = self._input.LA(1)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class AddExprContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def mulExpr(self, i:int=None):
            if i is None:
                return self.getTypedRuleContexts(DbaseFormulaParser.MulExprContext)
            else:
                return self.getTypedRuleContext(DbaseFormulaParser.MulExprContext,i)


        def PLUS(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.PLUS)
            else:
                return self.getToken(DbaseFormulaParser.PLUS, i)

        def MINUS(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.MINUS)
            else:
                return self.getToken(DbaseFormulaParser.MINUS, i)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_addExpr

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitAddExpr" ):
                return visitor.visitAddExpr(self)
            else:
                return visitor.visitChildren(self)




    def addExpr(self):

        localctx = DbaseFormulaParser.AddExprContext(self, self._ctx, self.state)
        self.enterRule(localctx, 14, self.RULE_addExpr)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 74
            self.mulExpr()
            self.state = 79
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            while _la==14 or _la==15:
                self.state = 75
                _la = self._input.LA(1)
                if not(_la==14 or _la==15):
                    self._errHandler.recoverInline(self)
                else:
                    self._errHandler.reportMatch(self)
                    self.consume()
                self.state = 76
                self.mulExpr()
                self.state = 81
                self._errHandler.sync(self)
                _la = self._input.LA(1)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class MulExprContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def unaryExpr(self, i:int=None):
            if i is None:
                return self.getTypedRuleContexts(DbaseFormulaParser.UnaryExprContext)
            else:
                return self.getTypedRuleContext(DbaseFormulaParser.UnaryExprContext,i)


        def STAR(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.STAR)
            else:
                return self.getToken(DbaseFormulaParser.STAR, i)

        def SLASH(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.SLASH)
            else:
                return self.getToken(DbaseFormulaParser.SLASH, i)

        def PERCENT(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.PERCENT)
            else:
                return self.getToken(DbaseFormulaParser.PERCENT, i)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_mulExpr

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitMulExpr" ):
                return visitor.visitMulExpr(self)
            else:
                return visitor.visitChildren(self)




    def mulExpr(self):

        localctx = DbaseFormulaParser.MulExprContext(self, self._ctx, self.state)
        self.enterRule(localctx, 16, self.RULE_mulExpr)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 82
            self.unaryExpr()
            self.state = 87
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            while (((_la) & ~0x3f) == 0 and ((1 << _la) & 458752) != 0):
                self.state = 83
                _la = self._input.LA(1)
                if not((((_la) & ~0x3f) == 0 and ((1 << _la) & 458752) != 0)):
                    self._errHandler.recoverInline(self)
                else:
                    self._errHandler.reportMatch(self)
                    self.consume()
                self.state = 84
                self.unaryExpr()
                self.state = 89
                self._errHandler.sync(self)
                _la = self._input.LA(1)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class UnaryExprContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def unaryExpr(self):
            return self.getTypedRuleContext(DbaseFormulaParser.UnaryExprContext,0)


        def PLUS(self):
            return self.getToken(DbaseFormulaParser.PLUS, 0)

        def MINUS(self):
            return self.getToken(DbaseFormulaParser.MINUS, 0)

        def atom(self):
            return self.getTypedRuleContext(DbaseFormulaParser.AtomContext,0)


        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_unaryExpr

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitUnaryExpr" ):
                return visitor.visitUnaryExpr(self)
            else:
                return visitor.visitChildren(self)




    def unaryExpr(self):

        localctx = DbaseFormulaParser.UnaryExprContext(self, self._ctx, self.state)
        self.enterRule(localctx, 18, self.RULE_unaryExpr)
        self._la = 0 # Token type
        try:
            self.state = 93
            self._errHandler.sync(self)
            token = self._input.LA(1)
            if token in [14, 15]:
                self.enterOuterAlt(localctx, 1)
                self.state = 90
                _la = self._input.LA(1)
                if not(_la==14 or _la==15):
                    self._errHandler.recoverInline(self)
                else:
                    self._errHandler.reportMatch(self)
                    self.consume()
                self.state = 91
                self.unaryExpr()
                pass
            elif token in [1, 2, 3, 4, 5, 21, 23, 24, 25, 26]:
                self.enterOuterAlt(localctx, 2)
                self.state = 92
                self.atom()
                pass
            else:
                raise NoViableAltException(self)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class AtomContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser


        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_atom

     
        def copyFrom(self, ctx:ParserRuleContext):
            super().copyFrom(ctx)



    class VarExprContext(AtomContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.AtomContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def IDENT(self):
            return self.getToken(DbaseFormulaParser.IDENT, 0)

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitVarExpr" ):
                return visitor.visitVarExpr(self)
            else:
                return visitor.visitChildren(self)


    class LiteralExprContext(AtomContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.AtomContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def literal(self):
            return self.getTypedRuleContext(DbaseFormulaParser.LiteralContext,0)


        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitLiteralExpr" ):
                return visitor.visitLiteralExpr(self)
            else:
                return visitor.visitChildren(self)


    class CallExprContext(AtomContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.AtomContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def funcCall(self):
            return self.getTypedRuleContext(DbaseFormulaParser.FuncCallContext,0)


        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitCallExpr" ):
                return visitor.visitCallExpr(self)
            else:
                return visitor.visitChildren(self)


    class FieldExprContext(AtomContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.AtomContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def fieldRef(self):
            return self.getTypedRuleContext(DbaseFormulaParser.FieldRefContext,0)


        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitFieldExpr" ):
                return visitor.visitFieldExpr(self)
            else:
                return visitor.visitChildren(self)


    class ParenExprContext(AtomContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.AtomContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def LPAREN(self):
            return self.getToken(DbaseFormulaParser.LPAREN, 0)
        def expr(self):
            return self.getTypedRuleContext(DbaseFormulaParser.ExprContext,0)

        def RPAREN(self):
            return self.getToken(DbaseFormulaParser.RPAREN, 0)

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitParenExpr" ):
                return visitor.visitParenExpr(self)
            else:
                return visitor.visitChildren(self)



    def atom(self):

        localctx = DbaseFormulaParser.AtomContext(self, self._ctx, self.state)
        self.enterRule(localctx, 20, self.RULE_atom)
        try:
            self.state = 103
            self._errHandler.sync(self)
            la_ = self._interp.adaptivePredict(self._input,9,self._ctx)
            if la_ == 1:
                localctx = DbaseFormulaParser.ParenExprContext(self, localctx)
                self.enterOuterAlt(localctx, 1)
                self.state = 95
                self.match(DbaseFormulaParser.LPAREN)
                self.state = 96
                self.expr()
                self.state = 97
                self.match(DbaseFormulaParser.RPAREN)
                pass

            elif la_ == 2:
                localctx = DbaseFormulaParser.CallExprContext(self, localctx)
                self.enterOuterAlt(localctx, 2)
                self.state = 99
                self.funcCall()
                pass

            elif la_ == 3:
                localctx = DbaseFormulaParser.FieldExprContext(self, localctx)
                self.enterOuterAlt(localctx, 3)
                self.state = 100
                self.fieldRef()
                pass

            elif la_ == 4:
                localctx = DbaseFormulaParser.VarExprContext(self, localctx)
                self.enterOuterAlt(localctx, 4)
                self.state = 101
                self.match(DbaseFormulaParser.IDENT)
                pass

            elif la_ == 5:
                localctx = DbaseFormulaParser.LiteralExprContext(self, localctx)
                self.enterOuterAlt(localctx, 5)
                self.state = 102
                self.literal()
                pass


        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class FuncCallContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def funcName(self):
            return self.getTypedRuleContext(DbaseFormulaParser.FuncNameContext,0)


        def LPAREN(self):
            return self.getToken(DbaseFormulaParser.LPAREN, 0)

        def RPAREN(self):
            return self.getToken(DbaseFormulaParser.RPAREN, 0)

        def argList(self):
            return self.getTypedRuleContext(DbaseFormulaParser.ArgListContext,0)


        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_funcCall

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitFuncCall" ):
                return visitor.visitFuncCall(self)
            else:
                return visitor.visitChildren(self)




    def funcCall(self):

        localctx = DbaseFormulaParser.FuncCallContext(self, self._ctx, self.state)
        self.enterRule(localctx, 22, self.RULE_funcCall)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 105
            self.funcName()
            self.state = 106
            self.match(DbaseFormulaParser.LPAREN)
            self.state = 108
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            if (((_la) & ~0x3f) == 0 and ((1 << _la) & 127975550) != 0):
                self.state = 107
                self.argList()


            self.state = 110
            self.match(DbaseFormulaParser.RPAREN)
        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class FuncNameContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def IDENT(self):
            return self.getToken(DbaseFormulaParser.IDENT, 0)

        def AND(self):
            return self.getToken(DbaseFormulaParser.AND, 0)

        def OR(self):
            return self.getToken(DbaseFormulaParser.OR, 0)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_funcName

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitFuncName" ):
                return visitor.visitFuncName(self)
            else:
                return visitor.visitChildren(self)




    def funcName(self):

        localctx = DbaseFormulaParser.FuncNameContext(self, self._ctx, self.state)
        self.enterRule(localctx, 24, self.RULE_funcName)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 112
            _la = self._input.LA(1)
            if not((((_la) & ~0x3f) == 0 and ((1 << _la) & 67108912) != 0)):
                self._errHandler.recoverInline(self)
            else:
                self._errHandler.reportMatch(self)
                self.consume()
        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class ArgListContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def expr(self, i:int=None):
            if i is None:
                return self.getTypedRuleContexts(DbaseFormulaParser.ExprContext)
            else:
                return self.getTypedRuleContext(DbaseFormulaParser.ExprContext,i)


        def COMMA(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.COMMA)
            else:
                return self.getToken(DbaseFormulaParser.COMMA, i)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_argList

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitArgList" ):
                return visitor.visitArgList(self)
            else:
                return visitor.visitChildren(self)




    def argList(self):

        localctx = DbaseFormulaParser.ArgListContext(self, self._ctx, self.state)
        self.enterRule(localctx, 26, self.RULE_argList)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 114
            self.expr()
            self.state = 119
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            while _la==20:
                self.state = 115
                self.match(DbaseFormulaParser.COMMA)
                self.state = 116
                self.expr()
                self.state = 121
                self._errHandler.sync(self)
                _la = self._input.LA(1)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class FieldRefContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser

        def BRACKET_REF(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.BRACKET_REF)
            else:
                return self.getToken(DbaseFormulaParser.BRACKET_REF, i)

        def DOT(self, i:int=None):
            if i is None:
                return self.getTokens(DbaseFormulaParser.DOT)
            else:
                return self.getToken(DbaseFormulaParser.DOT, i)

        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_fieldRef

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitFieldRef" ):
                return visitor.visitFieldRef(self)
            else:
                return visitor.visitChildren(self)




    def fieldRef(self):

        localctx = DbaseFormulaParser.FieldRefContext(self, self._ctx, self.state)
        self.enterRule(localctx, 28, self.RULE_fieldRef)
        self._la = 0 # Token type
        try:
            self.enterOuterAlt(localctx, 1)
            self.state = 122
            self.match(DbaseFormulaParser.BRACKET_REF)
            self.state = 127
            self._errHandler.sync(self)
            _la = self._input.LA(1)
            while _la==19:
                self.state = 123
                self.match(DbaseFormulaParser.DOT)
                self.state = 124
                self.match(DbaseFormulaParser.BRACKET_REF)
                self.state = 129
                self._errHandler.sync(self)
                _la = self._input.LA(1)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx


    class LiteralContext(ParserRuleContext):
        __slots__ = 'parser'

        def __init__(self, parser, parent:ParserRuleContext=None, invokingState:int=-1):
            super().__init__(parent, invokingState)
            self.parser = parser


        def getRuleIndex(self):
            return DbaseFormulaParser.RULE_literal

     
        def copyFrom(self, ctx:ParserRuleContext):
            super().copyFrom(ctx)



    class NullLitContext(LiteralContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.LiteralContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def NULL(self):
            return self.getToken(DbaseFormulaParser.NULL, 0)

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitNullLit" ):
                return visitor.visitNullLit(self)
            else:
                return visitor.visitChildren(self)


    class NumberLitContext(LiteralContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.LiteralContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def NUMBER(self):
            return self.getToken(DbaseFormulaParser.NUMBER, 0)

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitNumberLit" ):
                return visitor.visitNumberLit(self)
            else:
                return visitor.visitChildren(self)


    class FalseLitContext(LiteralContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.LiteralContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def FALSE(self):
            return self.getToken(DbaseFormulaParser.FALSE, 0)

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitFalseLit" ):
                return visitor.visitFalseLit(self)
            else:
                return visitor.visitChildren(self)


    class TrueLitContext(LiteralContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.LiteralContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def TRUE(self):
            return self.getToken(DbaseFormulaParser.TRUE, 0)

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitTrueLit" ):
                return visitor.visitTrueLit(self)
            else:
                return visitor.visitChildren(self)


    class StringLitContext(LiteralContext):

        def __init__(self, parser, ctx:ParserRuleContext): # actually a DbaseFormulaParser.LiteralContext
            super().__init__(parser)
            self.copyFrom(ctx)

        def STRING(self):
            return self.getToken(DbaseFormulaParser.STRING, 0)

        def accept(self, visitor:ParseTreeVisitor):
            if hasattr( visitor, "visitStringLit" ):
                return visitor.visitStringLit(self)
            else:
                return visitor.visitChildren(self)



    def literal(self):

        localctx = DbaseFormulaParser.LiteralContext(self, self._ctx, self.state)
        self.enterRule(localctx, 30, self.RULE_literal)
        try:
            self.state = 135
            self._errHandler.sync(self)
            token = self._input.LA(1)
            if token in [24]:
                localctx = DbaseFormulaParser.NumberLitContext(self, localctx)
                self.enterOuterAlt(localctx, 1)
                self.state = 130
                self.match(DbaseFormulaParser.NUMBER)
                pass
            elif token in [25]:
                localctx = DbaseFormulaParser.StringLitContext(self, localctx)
                self.enterOuterAlt(localctx, 2)
                self.state = 131
                self.match(DbaseFormulaParser.STRING)
                pass
            elif token in [1]:
                localctx = DbaseFormulaParser.TrueLitContext(self, localctx)
                self.enterOuterAlt(localctx, 3)
                self.state = 132
                self.match(DbaseFormulaParser.TRUE)
                pass
            elif token in [2]:
                localctx = DbaseFormulaParser.FalseLitContext(self, localctx)
                self.enterOuterAlt(localctx, 4)
                self.state = 133
                self.match(DbaseFormulaParser.FALSE)
                pass
            elif token in [3]:
                localctx = DbaseFormulaParser.NullLitContext(self, localctx)
                self.enterOuterAlt(localctx, 5)
                self.state = 134
                self.match(DbaseFormulaParser.NULL)
                pass
            else:
                raise NoViableAltException(self)

        except RecognitionException as re:
            localctx.exception = re
            self._errHandler.reportError(self, re)
            self._errHandler.recover(self, re)
        finally:
            self.exitRule()
        return localctx





